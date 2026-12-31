# Editing session and Save v1

#1285의 [완전 초기화](app-reset-v1.md)는 기존 pending-work/restart 검사를 재사용하며 현재 미저장 편집·초안·진행 작업을 먼저 정리해야 한다. 사용자가 삭제 범위를 확인한 뒤 로컬 복구 기록도 제거하므로 기존 일반 닫기에서의 복구 보존과 구분한다. 늦은 `beforeunload` 거부는 종료 후 helper 취소로 연결하며, CLI가 살아 있는 편집 owner를 확인 flag로 우회하지 못한다.

- Status: Implemented
- Last verified: 2026-12-31 — #2896의 빠른 저장 거부 조회 실패, 다시 불러오기와 저장 후 사본 유지, 분리 창 복원·복귀, 폴더 삭제 거절을 `recovery-reload`로 확인했다. 다른 절은 재검증하지 않았다.

- Boundaries: ADR-0001, ADR-0002, ADR-0003. Markdown remains the disk SSOT; Core operations and canonical validation remain the write path.

Brand defaults and packager overrides follow [the branding guide](../guides/branding.md) (#859). Product identity is separate from the fixed internal Host API; earlier verification records do not establish a migration from old Beta builds.

검증 이력은 [별도 기록](../reviews/editing-session-save-history-2026-11.md)에 보존한다.

## 연결에 고정된 세션 요청

로컬 재연결로 origin이 바뀌면 기존 세션·receipt의 후속 요청(저장·rollback·비서)은 전송 전에 명시적으로 거부한다. 새 작업만 새 client를 얻으며 같은 origin으로 다시 연결한 경우에는 기존 세션을 유지한다. 이미 전송한 요청은 재전송하지 않는다.

탭 admission과 복구 복원은 `apps/editor/src/tab-admission.ts`가 담당한다. 시작 복원 effect와 탐색 기억 수명은 `apps/editor/src/host-tab-restore.ts`의 훅이 담당한다. 작업 상태·콜백·focus ref는 App에 남기며, 문서 열기 거절·Reload 확인의 Dialog 표시만 `apps/editor/src/shell/DocumentOperationDialogs.tsx`에 둔다.

모든 탭 레코드는 작업 시작 시점의 client를 가진다. 열기·새 문서 생성·복구 복원·시작 시 기억 탭 복원은 같은 client를 탭까지 전달하고, 탭 생성 직전에 assertCurrent로 연결을 확인한다. 늦은 응답의 연결이 달라졌으면 host-connection-changed로 거부하며 열린 작업·기억·복구 데이터는 버리지 않는다. DocumentTab은 현재 client를 다시 조회하지 않는다. 세션 mount 시 고정한 client가 Reload·Save·Source·자산 생성과 미사용 자산 rollback을 담당하고, 저장 비교·이미지 선택기의 목록·시작 위치·미리보기는 소유 세션의 고정 client를 전달받고, 복구 비교는 열릴 때 캡처한 client로 요청한다. 다른 탭 활성화로 대상을 바꾸지 않는다. 로컬 Save/Restore/409 계약과 Core 저장 의미는 유지한다.

## 단일 연결의 기억·복구 형식 (#1595 PR 3)

문서는 Host가 반환한 path로 식별한다. 브라우저는 경로의 대소문자나 파일시스템 문법을 추측해 정규화하지 않는다. 탭 id와 recovery id는 각 세션의 불투명 식별자로 유지하며 현재 탭의 id/key를 바꾸거나 remount하지 않는다. 경로 식별과 요청 대상 고정은 별개다. 세션·receipt가 캡처한 client, 연결 변경 거절, AbortController와 늦은 결과의 admission 검사는 유지한다. 명시적인 열기·닫기·선택이 지연된 시작 복원을 이긴다.

| 자료 | 현재 형식 | 옛 형식과의 분리 |
| --- | --- | --- |
| Desktop 웹 즐겨찾기·최근 방문 | `${prefix}.webLibrary.v1`에 인증 정보를 뺀 전체 주소·제목, 출처별 PNG 아이콘 하나 | 즐겨찾기는 추가 순서, 방문은 최신 100개. 로그인 정보 지우기와 별개이며 앱 초기화로 지움 |
| 탭·열린/최근 폴더·접힌 구역 | `${prefix}.openTabs.v2`, `.openFolders.v2`, `.recentFolders.v2`, `.collapsedFolderSections.v2`; 문서 탭의 paths·activePath와 Desktop 웹 탭의 선택적 web 목록 | Host tuple 키와 이전 path-only 키를 읽거나 지우지 않음 |
| 최근 문서 | `${prefix}.recentDocuments.v1`에 `{ path, openedAt, savedAt, section? }[]` | 열린 탭과 독립된 origin별 기록 |
| 문서별 표 줄바꿈 | `${prefix}.tableWrapDocuments.v2`; path → boolean | 옛 tuple 키/값을 읽거나 지우지 않음; 전역 기본값 키는 유지 |
| 비서 마지막 대화 포인터 | `${prefix}.assistantConversation.v2`; conversationId | 옛 `:local`/원격 포인터는 읽거나 합치지 않음; Host의 대화 본문은 변경 없음 |
| 복구 | IndexedDB `${prefix}-recovery-v3`, DB protocol 1, record version 3, hostId 없음 | 기존 `${prefix}-recovery` DB와 그 v1/v2 기록·writer를 열거나 갱신하지 않음 |
| 복구 barrier/ticket | 단일 `all` 세대와 `["session", id]` → `{generation, expiresAt, path}`; ticket `[allGeneration, sessionNonce, issuedAt]` | 새 DB 안에서만 획득·검사하며 옛 writer는 새 기록에 접근하지 못함 |
| clean acknowledgement | `${prefix}.recoveryClean.v2.${id}` → recordingGeneration | 옛 v1 ACK를 읽거나 지우지 않음; 새 dirty 세대와 비교하는 기존 절차 유지 |

`${prefix}`는 `brand.storagePrefix`다. 정상 저장·종료 후 새 앱을 시작하면 탐색 기억·문서별 표 설정·마지막 대화 자동 재개가 한 번 초기화된다. 옛 복구 기록은 이 앱에서 미지원이며 자동으로 로컬 문서에 적용하지 않는다. Migration은 하지 않고 옛 DB/키 및 원본 문서를 그대로 둔다. 미래 버전 기록은 plaintext 구제·복원 거절 UI에 남기되 현재 버전의 expiry/clean 규칙으로 자동 삭제하지 않는다. 새 DB에 잘못 들어온 구형·hostId 포함 기록도 조회/복원에서 거절하며 expiry/clean 정리의 근거로 쓰지 않는다.

단일 범위로 바꾸어도 복구의 전역 세대, 세션 nonce, recorder epoch·recordingGeneration, 트랜잭션과 clean acknowledgement는 유지한다. 삭제/이름 변경/폴더 휴지통은 다른 창의 지연 첫 기록도 무효화한다. 폴더 정리는 Host가 확인한 정확한 path와 캡처 당시 기록·writer 세대가 일치할 때만 지운다. 오래된 clean ACK는 새 dirty 기록을 지우지 않으며, 새로운 적용 편집만 새 ticket을 얻는다. 문서·Core 의미·revision·공식 write path와 닫기 보호는 바꾸지 않는다.

## Text editing sessions (#817)

[Text documents](document-support-v1.md#text-files-in-the-editor-817) share tab identity,
explicit Save/shortcut, dirty indication, Save/Don't save/Cancel on close, all-tab
beforeunload and Desktop restart protection with native documents. #939 adds a
view-only current-buffer Markdown display for non-native `.md`, defaulting to Read;
Read/Text switching does not save, discard, or replace the text session. A plain textarea
uses browser editing/selection/history. There is no formatting, block UI, native Visual/
Source toggle or native pre-save comparison. A short permanent text-mode explanation
sits above the input, below the shared tab/Save row. Text has no unapplied properties.

Save captures a string and acknowledges only that submitted string plus its returned
revision. It keeps the mounted input, selection and native history. Input typed while
Save waits remains dirty and recoverable. The acknowledgement reuses the last edit's
ticket. If the user clears recovery records while Save is pending, the text stays
in the tab and recording resumes only after another edit.
Failure/conflict keeps local text and leaves external bytes untouched.
Reload confirms before discarding local text and asks Host to
classify the file again, replacing the editor only after a successful read. Unedited
source preserves BOM, CRLF and trailing whitespace. Once edited, the submitted text
is the textarea value (browser line breaks are LF). Text over the
[2 MiB limit](document-support-v1.md#text-files-in-the-editor-817) of plain-text files fails
to save like any other failure: the tab stays dirty and recoverable. Host writes that string unchanged after path and revision checks, including after recovery or a rename. The kind is classified again on Open or Reload.

The existing IndexedDB recorder, barriers, retention, deletion and path changes also
serve text sessions. A text snapshot carries `kind: text`, a text file descriptor,
current text, acknowledged saved source and revision. It carries no native read model,
Tiptap snapshot or semantic edits. Restore validates this shape and mounts only the
text editor; native recovery cannot consume text snapshots. Restore does not write or
reclassify a file, and retains the old revision so an external change still conflicts.
Comparison reads current disk text without Core replay; the recovery copy is the exact
recorded string. Native recovery and canonical replay remain unchanged.

`pnpm browser:test text-mode` covers exact Save/Reload, retained input during delayed
acknowledgement with and without clearing recovery records, close cancellation/Save/discard,
unload protection, text recovery and external conflict, Reload across native/text admission,
and a JSON file with the size limit. Host tests cover raw-request
schema isolation, revision conflicts, file commit failure/cleanup and unchanged bytes on failure.

Text editing has no CLI command because it adds no document semantic operation.
The shared Host remains stateless, using existing revision checks, temporary sibling
and rename in `packages/file-commit`; no daemon, backend state or autosave is added.
Windows can briefly refuse the rename (`EPERM`) while another process holds the previous file.
It is then retried for about 0.1 seconds, checking the revision before each attempt.

## Child-folder Trash (#1401)

Folder Trash refuses while any descendant tab in this window has applied unsaved changes,
property drafts or an unconfirmed quick save, including when polling ended without verification.
For restored tabs and tabs returned from another window, the live editor determines whether
edits remain. Until the editor is available, the initialization snapshot protects the tab.
An open tab protects its current recovery ID and any outstanding IDs it retained across Reload,
including after a window handoff. The same generation
acknowledgement as in the recovery list excludes obsolete copies after Save or Undo.
Both the tab path and the record path count if they differ.
The confirmation names those documents and asks for Save first. For a retained copy from before Reload,
it directs the user to review recovery in Notifications or reopen the file. The same guidance applies
when only the Host can identify a descendant, such as through a junction. Saved descendant tabs close only after a successful Host receipt. Local
recovery cleanup captures record/writer generations and asks the Host to verify their actual
filesystem membership before moving. It deletes only captured unchanged records and writers
whose exact locators are in the successful Host receipt. Native realpath plus directory dev/ino
handles junction aliases without merging NTFS `k` and `K`. Missing/unidentifiable paths,
unrelated directories and newer record/writer generations remain untouched.
Only the recorders of tabs inside the folder are suspended during the request, with surviving sessions
resumed afterwards; the others keep recording. No lexical prefix or case-folding authorizes folder cleanup. On refusal
or an uncertain result, tabs/records remain available. Recovery
storage failure after disk success remains visible. The CLI cannot inspect another window's
drafts or clear its browser-local storage. Other windows follow the existing file-deletion
boundary. [Explorer behavior](editor-ux-shell-v1.md#child-folder-trash-1401).

## File deletion and rename (#505 / #504 PR A)

Confirmed file deletion closes its open tab, discards applied edits/property drafts and deletes
all recovery records matching its path. Dirty work requires the explicit Delete and discard changes
confirmation instead of the ordinary tab Save/Don't save prompt.

From the confirmation until the Host replies, the tabs of the file or folder take no edits, Save, Reload or view change. A
failure gives them back with their unsaved content, undo history and selection. If the user closes such a tab, a later
failure does not reopen it. [Explorer behavior](editor-ux-shell-v1.md#deleting-without-waiting-2811).

Renaming a document file in the same folder keeps the mounted editor, history, selection and drafts. It changes the live
session locator and tab navigation, then moves matching recovery record paths and snapshot file
paths in one IndexedDB transaction. Each applied edit registers the live locator in its existing
session barrier without capturing the document snapshot. File operations revoke every barrier
registered to the old path in the record-move/delete transaction, including another window's ticket
before its first record. Queued local recording is also cancelled during the Host operation;
subsequent dirty recording uses the new locator and a fresh nonce. Other paths and later edits
keep their permissions. No new store or path tombstone is added. No file reread or semantic rewrite
occurs. Storage failure after disk success is visible and does not pretend the disk operation failed.

Deletion/rename recovery barriers match exact path strings. Until [#372](https://github.com/litzio/litzio/issues/372)
decides Windows locator identity, case-only aliases (for example, a different spelling in URL
`?path=`) are treated as separate paths. Another window's delayed first recovery write may then
leave an old-path record. There is no data loss; the extra record can be discarded.

[Shell](editor-ux-shell-v1.md#file-context-menu-505--504-pr-a) and
[Host](filesystem-host-boundary-v1.md#file-deletion-and-rename-505--504-pr-a) specify entry/validation.

### Explorer file move (#2201)

The Explorer and CLI use the [shared move operation](filesystem-host-boundary-v1.md#file-move-2201).
The initiating window protects its editors from input while the operation is pending. A native
or text tab with unsaved edits or property drafts stays at its original locator with its local
work. The Host refuses the move before publication and the notification center asks the user to
save before moving. A moved file's open tab and local recovery follow the destination path as
for Rename. When the Host rewrites its saved bytes, the tab loads the destination as a new saved
checkpoint. Other clean tabs whose references to a moved image change reload through the normal
load path. An image move first shows the same [reference review](#referenced-image-rename-504) as rename. Dirty referring documents appear as skipped in the move receipt. The notification
center shows updated and skipped documents when present.

### Referenced image rename (#504)

Renaming an image updates its references in saved native documents in the image's
[reference scope](filesystem-host-boundary-v1.md#file-deletion-and-rename-505--504-pr-a) through Core
and the shared Host, after the user reviews the checked folder and the documents it rewrites. For Sidebar rename, every dirty referring document tab in the requesting
Editor window blocks the operation, including inactive tabs and unapplied property drafts. The
error below the filename names the documents and asks to save first. The image and documents remain on disk as they were.
Applied snapshots supplement saved references, so adding a reference only in unsaved work also
blocks. Removing a saved reference in unsaved work still blocks until saved.

The file-operation guard blocks editing through the rename request and subsequent reads. All affected clean
tabs use the existing load/accept path to install their new source, revision and Core read model
before the name input closes. They return to Visual view and start a new editor/history checkpoint;
old undo history cannot silently restore obsolete image paths. Tab order and active tab stay the
same. A read failure names the affected tab and remains visible; its old revision still prevents
overwriting the changed disk file. On incomplete Host rollback, affected clean tabs likewise
reload actual remaining disk contents. Skipped unreadable/non-native files appear in a notice.

Only tabs in the same Editor window participate in the dirty check. No other-window/browser-tab
live-state communication is introduced. **Cross-window protection is Save-time
revision conflict**: another window retains its local edits, but its next Save against the old
revision is refused after reference rewriting. The current #372 locator-alias limitation remains.
Image/document commit order and best-effort rollback limits are specified by the
[Host contract](filesystem-host-boundary-v1.md#referenced-image-rename-504-pr-b).

### Figure-form image rename (#652)

The explicit Rename action in Figure Advanced (#757), separate from Done/outside metadata
completion, validates image/alt/label and preflights the existing Core-backed label/reference
transaction before requesting the #504 Host rename. While the request and clean-tab reloads run,
a modal busy surface blocks new document input and cancellation. Host refusal leaves every form
field intact and applies no Alt/Label edits. On success, the initiating session stays mounted:
only its matching image paths and acknowledged saved-snapshot paths change, with the new Host
revision. The original opening source/model stays the replay baseline; `base.savedEdits` advances
to the path-adjusted saved snapshot when the disk revision changed, without acknowledging local
unsaved content. Other sessions retain #504 protection and reload behavior.

Path retargeting is an `addToHistory: false` engine transaction. A session-local alias map also
retargets Figures restored from old undo/redo/deletion steps, including successive renames.
It keys aliases by Figure locator and an Editor-only attachment identity, renewed when the user
attaches a different image. This prevents a fresh upload/choice reusing an old filename from
being mistaken for the renamed image. Identity is not Markdown/Core semantics and is excluded
from applied-content dirty comparison. Host-confirmed historical equivalent spellings are
included even when they exist only in history after Save. Retired aliases remain scoped to
their attachment so reusing an old filename for a different file does not retarget that history.

Other open Figure forms follow applied path retargeting only when their Image draft still
equals the previous applied URL. Their Alt/Label drafts remain intact. An unchanged filename
input follows the new stem; a custom filename draft remains user input. A directly changed
Image draft is retained and uses the existing Core Figure validation on Apply (including the
existing missing-image display if a user explicitly chooses a missing path). It is not silently
replaced: that draft can intentionally select a different file, so matching the old applied
string is the boundary for automatic propagation.
Alt/Label Apply remains a normal independent Undo event. Undo cannot rename the file or resurrect
an obsolete path. Recovery snapshots contain the current/saved paths; recovery does not persist
engine history. An incomplete Host rollback follows #504's explicit reload/error handling;
transport loss can leave an uncertain disk outcome and must be reported, not silently retried.
No new Core semantic operation or CLI surface is added: #504 owns the file/reference operation.

## Editor ownership

The Editor-internal [`useDocumentSession`](../../apps/editor/src/useDocumentSession.ts) owns one document's path, opening read model and
source, acknowledged revision and `savedEdits`, Source content/view, status/errors/notices,
draft/asset/dirty flags, heading numbering, outline store and keyed `DocumentEditor` lifetime.
It handles Save, Source, Reload and image selection. Each mounted `DocumentTab` owns one hook
and `DocumentEditor`; each [editor group](editor-ux-shell-v1.md#two-editor-groups-488)
shows its active tab. `host-tab-restore.ts` owns startup requests and tab navigation memory;
`App` owns Open/New requests,
the path-based tab list, folder tree, preferences, shared header/outline, Desktop integration
and the shared **Save / Don't save / Cancel** close dialog. A tab is added only after Host success.
Opening a Host-returned path already in the list activates its existing session without replacing it,
moving that tab into the requested group when needed.
The Desktop first document and an explicitly chosen sample enter through this same first-tab flow.

Async completions and editor callbacks belong to the session and editor generation that
started them, using a small per-instance [lifetime guard and request module](../../apps/editor/src/document-session.ts). Replacing the document or disposing the session invalidates old completions;
Save acknowledges its captured editor and opening base only. A superseded Open cannot
replace a newer result. Unused copied images retain their original document's rollback
receipt. This is an Editor lifetime boundary, not a Host session or a new Core operation;
there is no CLI command to add. Every tab retains its own opening snapshot, acknowledged revision,
Source view, editor history and drafts. No tab limit or automatic eviction is imposed.

## Save acknowledgement

검증 명령과 통과 조건은 [편집 세션과 저장 검증](../test/README.md#편집-세션과-저장-검증)을 따른다.

Label property Apply (#374) uses Core's [label rename plan](section-references-v1.md#editor)
against the live target/reference context and commits the properties and reference attributes in
one engine transaction. Collection submits those final reference contents alongside label deltas.
Replay assigns labels without another reference rewrite, preserving manual retargeting made after
Apply and avoiding a second rename based on the opening snapshot. Save acknowledgement retains
this history, so Undo/Redo across Save restores the coupled label/reference change.

Open/New starts a session with the original Markdown, its Core read model and one Tiptap editor. Opening projection is initialized lazily once per keyed editor lifetime (StrictMode may verify the initializer twice); Open/New/Reload mount a new editor, while renders and Save retain it. `sourcePath` addresses that **opening snapshot**, not the latest disk positions. A successful Save updates the acknowledged revision and submitted editor snapshot; it does not remount the editor or replace its document/history. ProseMirror owns selection and Undo/Redo, including edits that predate Save. Before capturing the submitted snapshot, Save reflects Core's `paragraphInlineContent` tail cleanup in the live editor (#1127). The same transaction also removes Core-defined leading ASCII indentation from prose paragraphs (#1160), excluding Figure captions. Outside IME composition, prefix removal uses ordinary engine selection mapping, including a caret inside the removed prefix. During active IME composition, Save skips live prefix/tail cleanup and history-boundary dispatch: it submits the current snapshot through the unchanged Core write path without replacing the browser composition range. Continuing/confirming composition remains a new unsaved edit; the next Save outside composition cleans the screen and persists the confirmed text. A single engine transaction removes the suffixes in prose paragraphs (including nested list items, quote/admonition bodies, Figure captions and endnote definitions); table cells/captions and headings keep their separate contract. A caret in a removed tail, or a selection touching it, retains that active tail for a later Save after moving away or canonical reopening. Other selection positions follow the engine's ordinary mapping. Cleanup is one separate Undo event, with Redo returning to the clean saved snapshot. This happens before submission: a failed Save still keeps the undoable local cleanup and does not advance the saved checkpoint.

Outside IME composition, Save closes the current history group so input typed while the request runs remains a subsequent undo event. Outside IME composition, the submitted snapshot already contains cleanup, so acknowledgement does not create a second edit or a re-save loop; input during the request remains dirty.

Extension and view option identities also remain stable for this keyed lifetime, preserving NodeViews that hold drafts across React rerenders. [Endnotes](footnotes-v1.md#editor) need no session state of their own: Core's snapshot already places them after the body, the displayed order is the saved order, and canonical write places them again.

Open/New/Reload return the source, editable model, `endnotesInPlace`, and `normalizationPending`. Core compares the opened source with the canonical Markdown from admission. A difference enables the tab-row notice and Changes before saving even with a clean editor. The notice and a clean editor open the comparison on Source. The menu and command center keep the Visual default when edits are pending.

Save returns the written revision and `normalizedLineCount` for structured writes. CLI `apply-batch`, `format`, and single edits include the same field in successful JSON receipts and print a line in text mode when the count is positive. The count comes from the previous disk source and its canonical Markdown before edits. For each consecutive group of changed lines, count the larger of the removed and added line totals. This can overcount lines actually normalized when the edit also changes those lines. A canonical input or a write skipped as unchanged reports zero. A local write also returns its pending verification indicator. A positive count appears in the existing Editor save status tooltip. A request with `describe: true` (the plugin document view sends it) also receives `blocks`: for each top-level block whose edits differ from the previously accepted cumulative edits, the accepted document's `inspect --format json` nodes. The full path reads them from its readback model and the quick path from its accepted local baseline. A Save with structural edits is not described. `describe` is a reply option only; it is not part of the replayed or remembered edits. It does not return or project a replacement display model. Replay produces canonical Markdown through the same Core operations and final serializer used for Source and previously acknowledged edits. The final-state pending Figure rules remain distinct from operations' composable intermediate-state checks. Open/New still run canonical writeability preflight.

The HTTP Save/Source boundary requires a document path, a 64-character SHA-256 revision and `base.source`; `base.savedEdits`, when present, must be an edits object. Missing or malformed session fields and non-array edit collections are rejected with 400. A well-formed stale revision still produces 409. Internal file helpers can replay against a supplied disk snapshot without an HTTP session; this is not an alternate browser write route.

Malformed UTF-8 document files/request bodies and unpaired Unicode surrogates in applied content are rejected without a Save acknowledgement or file replacement. Source uses the same Core Unicode validation as Save. Valid Korean, emoji and literal U+FFFD retain their actual UTF-8 bytes; revisions match those bytes, so a subsequent Save does not create a false external-change conflict.

Save requests include the opening Markdown and the last accepted Core edit payload (`base.source`, `base.savedEdits`). The local Host first compares the requested revision with the actual disk. If the opening source differs from disk, the result of replaying the previous edits through Core must match the disk bytes exactly. On the full path Host then applies the new payload to the opening source through Core and checks the final canonical output by reading it back. Both replays share the same admitted, read-only opening snapshot and editable model. Within each replay, paragraph content edits apply their individual checks in request order on a private Core copy. A failure identifies its edit and discards the copy. The submitted block order is applied by one Core `reorderBlocks`, with the canonical block-boundary check on the final order. This permits saving Undo/Redo of insertions, deletions, splits, merges and table changes without turning snapshot paths into persistent identities. An arbitrary replacement source or stale checkpoint is rejected.

The Host reads the actual disk bytes and verifies the revision on its main thread. A Host-owned worker performs native admission, replay, canonical writing and readback. The Host rechecks access and the revision, commits the completed bytes through the common file replacement path, and acknowledges the Save. Saves to the same resolved file are processed in order once their request bodies are accepted. Each reads the disk after the preceding Save settles. Saves to different files can submit independently to the shared worker. An Open takes a disk snapshot without waiting for a Save of the same file. Atomic replacement gives the read either the previous or the newly committed bytes, and its revision describes those exact bytes.

The worker keeps a disposable memory of successful admission and file commits. It can reuse an opening read and its writeability check for exactly the same source at the same path. Only after the Host confirms a successful commit does the worker remember the opening source and edit fingerprints, the written bytes and revision, and the Core readback model. A later Save may reuse that previous result only when its path, opening fingerprint and previous edit fingerprint match, and a fresh disk read matches the remembered revision and bytes. Otherwise it replays the previous edits. The worker holds up to 16 path entries within a 64 MiB serialized-size budget and evicts the oldest stored entry first. Restart or eviction discards the corresponding memory. Source and recovery previews independently validate their session checkpoint without updating the memory. Session ownership remains with the Editor.

Consecutive plain-text replacements of distinct cells in one pipe table can share a Core copy and one table round-trip check. The pipe boundaries and grid stay the same, and the text cannot change adjacent cells or document references. The text can include common punctuation for values and units, with periods limited to decimal numbers. Core declines grouping when it cannot establish those conditions or the grouped check fails. Replay then checks each original edit in order and reports the first refusal at its original location. CLI batch and structured assistant edits use the same Core check once batch endnote placement is established.

A foreground worker failure or timeout returns an error before file replacement and the next calculation can start a fresh worker. A disconnect observed before commit cancels the pending calculation. Once commit starts, a missing reply can still leave the client uncertain about the committed revision. See [Host lifetime](http-host-v1.md) for shutdown and logging.

Historical Save replay and nested-parser verification: [Save, switching and property interaction evidence](../reviews/editing-session-save-history-2026-11.md#save-switching-and-property-interaction-evidence).

### 빠른 저장 (#1983)

문서 탭과 플러그인 문서 보기의 내용 편집은 같은 HTTP Save를 쓴다. worker는 Host가 직접
검증한 정규 바이트와 Core 범위 지도를 승인 결과와 함께 보관한다. 열기의 원문이 첫 정규
출력과 정확히 같아도 이 기준이 된다. 저장 시 실제 디스크의 revision과 바이트가 기준과
같아야 하며, 다른 출발 원문의 승인 기록에는 열기·이전 편집 지문도 일치해야 한다.
범위 지도도 기존 경로 수·크기 예산과 퇴출 규칙을 따른다.
맨 파이프 표도 같은 정규 작성기로 블록을 다시 쓴다. 디스크가 현재 정규 표기와 다르면
전체 저장으로 새 정규 바이트와 범위 지도를 확인한다.

요청은 열기 기준의 누적 편집을 유지한다. Host는 이전과 이번 내용을 비교해 바뀐 경로 하나를
Core에 전달한다. 구조·문서 설정·지원 밖 편집이 섞인 누적 요청, 여러 내용 변경, 적격 여부를
확정할 수 없는 경우는 전체 재생을 사용한다. 병합 칸·여러 머리글 행·칸 안 블록이 있는 복잡한 표([ADR-0024](../adr/0024-complex-tables.md))의 칸도 전체 재생으로 저장한다. 머리말이 없거나 본문에 [독립 HTML 주석 블록](document-support-v1.md#standalone-html-comments-2078)이 하나라도 있는 문서는 모든 편집에 전체 저장을 사용한다. Undo로 편집 항목이 없어지면 열기 시 내용이
후보다. [Core 조건](document-support-v1.md#local-canonical-output-1983)을 통과하면 Host는
기존 교체 직전 revision 검사를 거쳐 승인한다.

임시 `verify-local-write`는 승인 뒤 같은 출발 원문·편집으로 전체 Save를 계산한다. 대기 중인
응답 요청을 worker에 먼저 보낸다. 이미 실행 중인 확인은 같은 worker에서 끝까지 실행한다.
일치한 뒤에도 디스크 바이트가 그대로일 때만 다음 빠른 저장 기준으로 승격한다. 확인이
끝나기 전에 도착한 같은 문서의 다음 저장은 즉시 전체 경로를 선택한다. 이전 편집의 전체
재생이 현재 디스크와 다르면 기존 충돌 규칙을 적용한다.

다르면 빠른 결과의 revision과 정확한 바이트가 여전히 디스크에 있을 때만 전체 결과로
교체한다. 전체 Save가 거부한 편집은 빠른 저장 직전 바이트로 되돌린다. 새 저장·외부 변경을
덮어쓰지 않는다. Host는 그 파일의 빠른 저장을 종료 때까지 끄고, 유형·결과·블록 수·
편집 블록 번호(표 칸이면 행·열 포함)를 문서 내용과 파일 경로 없이 daemon 로그에 남긴다.
확인 중 worker가 종료되면 새 worker에서 같은 확인을 한 번 더
실행한다. 확인을 끝내지 못하면 그 파일의 빠른 저장을 끄고 미확인 상태를 알린다.

승인한 세션은 확인 receipt를 조회한다. 파일 이동이나 삭제로 조회 경로가 사라지면
Host는 확인 성공을 표시하지 않고 조회를 끝낸다. 전체 쓰기가 승인한 바이트로 교정하면 기존
알림 센터가 알리고, 깨끗한 탭이나 보기는 다시 읽는다. 이후 입력은 화면에 남으며
바뀐 디스크에 덮어쓰지 않는 기존 보호를 적용한다. 전체 쓰기가 거부하면 탭과 문서 보기는
직전 저장 기준을 복원한다. 거부된 편집과 이후 입력은 미저장으로 남고 기존 저장 오류에
블록 위치와 이유가 표시된다. 되돌림이 완료된 파일의 다음 저장은 직전 revision에서
전체 경로를 탄다.

빠른 결과를 받은 탭은 확인 전에 직전 기준과 현재 편집을 로컬 복구 사본에 기록한다.
일치 또는 바이트 교정 receipt를 받으면 확인된 편집만 복구 대상에서 제외한다.
확인 전에 탭이나 창을 닫으면 사본이 남는다. 전체 쓰기가 파일을 직전 바이트로 되돌렸다면
다음에 파일을 열 때 기존 복구 흐름으로 작업을 이어갈 수 있다. 파일을 직접 다시 열거나
앱이 기억한 탭을 복원할 때, 확인 대상 편집만 담은 사본의 Host receipt를 조회한다. 일치
또는 바이트 교정이 확인되면 그 사본을 정리한다. 새 Host에 receipt가 없으면 기존 복구
미리보기로 그 사본의 편집을 전체 정규 쓰기에 적용한다. 결과가 현재 디스크 원문과
일치할 때만 사본을 정리한다. 결과가 다르거나 전체 쓰기가 거부하면 기존 복구 흐름을
따른다. 다시 열 때의 미리보기는 #1986의 확인 완료 건수에 포함하지 않는다.
[ADR-0006](../adr/0006-native-document-boundary.md#amendment-국소-정규-저장-1983)에
따라 확인 전 Host 종료가 남기는 틈은 다음 열기의 네이티브 검사로 확인한다.

빠른 저장이 미확정인 문서 탭에서 **다시 불러오기**가 성공하면 새 편집기는 새 복구 ID를 쓴다.
이전 기록만 위의 다시 열기 기준으로 확인한다. 거부되었거나 확인할 수 없는 편집은 이전 사본에 남는다.
탭은 그 ID를 사본이 남아 있는 동안 기억한다. 알림의 **복구 기록 확인**으로 기존 복구 창을 열 수 있다.
알림을 닫아도 사본은 남으며 문서를 닫았다 다시 열어 확인할 수 있다. 새 편집기의 입력, 저장, 실행 취소,
다시 불러오기와 탭 닫기는 새 ID의 기록만 바꾸거나 지운다. 다시 불러오기 자체는 사본을 복제하지 않는다.
[복구 알림](../reviews/assets/recovery-reload-2896/after-reload-1440-light.png)과
[폴더 삭제 거절](../reviews/assets/recovery-reload-2896/after-folder-1440-dark.png)은 같은 탭의 예다.
문서 보기의 [교정 전](assets/fast-save-1983/before-1440.png)과
[교정 알림](assets/fast-save-1983/corrected-1440.png)은 같은 화면의 합성 문서다.

`LITZIO_LOCAL_WRITE=0`으로 Host를 시작하면 전체 저장만 사용한다.
`litzio local-write-statistics --host <origin> --json`은 앱 데이터의 확인 완료·불일치·서로
다른 문서·2,000블록 이상 문서·첫 집계일·마지막 불일치일(UTC)을 문단과 표 칸별로, 전체 경로
선택은 사유별로 제공한다. 중복을 제거한 전체 문서 수도 제공한다. 내부에 경로 지문을
저장하며 CLI에는 집계만 반환한다. 규칙 수정으로 집계를 다시 시작할 때 저장소의 규칙
버전을 올린다. 현재 규칙 버전 9에는 [숫자에 인접한 달러 구분자의 읽기·쓰기 규칙](document-support-v1.md#canonical-output-and-compatibility)이 반영되어 있다([#2076](https://github.com/litzio/litzio/issues/2076)). 코드 펜스의 언어 뒤 정보를 정규 원문과 인접 블록의 의미 비교에 포함하고, 변경 블록 또는 인접 구간에서 원문 손실이 감지되면 전체 저장 경로로 넘어간다([#2070](https://github.com/litzio/litzio/issues/2070)). 코드 펜스 정보가 있는 문서도 정규 바이트 기준을 충족하면 집계한다. [#1986](https://github.com/litzio/litzio/issues/1986)의 종료 조건을 채우면
`verify-local-write` 확인·교정·알림·CLI·집계와 이 임시 계약을 걷어낸다. CI에서는
기존 씨앗 고정 사례 112건과 머리말 사례 12건, 코드 펜스 인접 사례 6건을 대조한다. 릴리스 준비 때 전체 대조를 main에서
`pnpm exec tsx packages/core/test/local-write-corpus.ts`로 수동 실행해 불일치가 0건인지
확인한다. 대조 검사는 뒤따르는 확인을 걷어낸 뒤에도 유지한다.

## Recovery snapshot initialization

`DocumentEditor` accepts an optional internal `EditorSnapshot`: current `editorDocument` and
last acknowledged `savedDocument`, and optional `editedBlock` (see [last edited section](#마지막으로-고친-절-2874)). Window transfers and folder operations receive independent
copies of both documents. For recovery recording, the snapshot holds the saved baseline by
reference. IndexedDB `put()` synchronously clones the entire record, including that baseline.
The opening read-model projection remains the structure guard's baseline for Open, New and
Restore. Restored current content does not become the saved baseline.
The deletion plugin starts with the current snapshot's declared deletions. All three new-block
locator allocators reserve values from both snapshots, including locators found only in the
saved snapshot; existing locators are never renumbered. Reservation validates all paths in both
snapshots before updating any allocator counter, so a rejected restore leaves subsequent allocation
unchanged.

`useDocumentSession` can capture and initialize this state together with the opening source/read
model, path, acknowledged revision, last accepted `savedEdits` and existing endnote-placement
notice. The collector still uses the opening model and current engine JSON. Save acknowledgement
still advances only the submitted snapshot; a snapshot captured during Save contains the previous
acknowledgement until success, and failure changes neither checkpoint. Reload clears the internal
restored initializer only after a successful read.

Initialization accepts the current Editor schema only. It checks schema content, lossless retention
of supplied fields/marks, opening locators and declared deletion metadata; it throws an explicit
`Incompatible editor snapshot` error instead of dropping unsupported content. It does not run the
canonical collector/writer as a restore gate: empty headings, duplicate labels and invalid Unicode
can remain applied editor content and still fail Save. Schema-compatible initialization is not a
claim that arbitrary old/future JSON or inconsistent source/revision/edit checkpoints are recoverable.
The producer excludes temporary empty locators from deletion tracking. The existing Host replay
and canonical checks still govern Save.

Owner decision (2026-10-29, [#705](https://github.com/litzio/litzio/issues/705)) ends
the #331 and pre-#577 recovery exceptions under [AGENTS.md](../../AGENTS.md)'s rule
excluding historical-data compatibility unless migration is explicitly requested.
Empty deletion sentinels, missing table-caption children and former `attrs.caption`
records are rejected by the common validation path, without repairing either checkpoint.
The rejection is caught by the recovery review before session or storage replacement;
other records and open documents remain available. The separately stored plaintext
copy remains selectable and copyable, verbatim. No old caption-attribute extraction
or structured migration is provided.

Pending image-less Figures are applied content. Snapshots exclude Undo history, selection/scroll,
unapplied property drafts, in-flight requests and image binary backups. Autosave remains deferred
(#297). No Core/Host semantics change or new CLI operation is needed: this initializes an existing
Editor session and adds client-local persistence, not a new document semantic operation.

## Local recovery records

The client records applied dirty work in IndexedDB (`${prefix}-recovery-v3`) in the current browser/app
profile and origin. The original Markdown remains the SSOT. Records contain a format version,
independent session identifier, Host-normalized path, recording time, independent plaintext recovery copy,
and the PR1 snapshot: current/saved engine documents (including deletion metadata and new locators),
opening source/read model, acknowledged revision and `savedEdits`. Canonical validation is not a
recording gate. Unsaveable applied content and pending Figures remain recoverable.

An applied editor update schedules a write after 500ms; continued typing does not postpone that
first turn indefinitely. Each session serializes writes and captures its **live** snapshot at the
actual IndexedDB write turn, rechecking applied dirtiness then. Save success with newer applied
edits schedules recording against the newly acknowledged revision and saved baseline. A clean Save
deletes only that session's record. Recording failures never block input, Save or closing; a standing
message identifies the failure. Recovery and original Save are separate operations with no atomicity
claim. Input after the last successful record can be lost, including on normal close.
The 500ms interval is scheduling, **not a durability deadline**. The prior final-v3 two-page ticket
measurement (p95 about 2.4s) remains a known limitation, not a guarantee or a new PR3 measurement.

An applied update that returns to the acknowledged saved snapshot, including Undo, synchronously
acknowledges that session as clean in origin-local `localStorage` (#409).
Discard of an already-clean session after Save also writes this acknowledgement before starting
asynchronous IndexedDB deletion (#994). A reload immediately after Saved therefore
cannot treat the just-saved record as dirty and skip reopening its remembered tab.
The acknowledgement remains session/generation-specific; other sessions and subsequent
input stay recoverable. Storage failures retain the existing visible warning and do not
turn successful disk Save into failure. Dirty explicit discard still requires successful
IndexedDB deletion; failure keeps its recorded work visible. It reuses the editor's
existing applied-content dirty comparison, including the submitted snapshot acknowledged by Save,
rather than comparing recovery text with the current disk file. Each `litzio.recoveryClean.v2.<id>`
entry contains only that session's nonnegative recording generation counter: no path, content, revision, cursor
or history. Current v3 records carry the optional `recordingGeneration` field; records without it
never authorize clean-acknowledgement deletion. Old v1/v2 records stay in the separate old database
and are not read by this editor. Restore starts the
moved record at generation zero of the new session. Redo or new applied input removes the acknowledgement
**before** obtaining a recording ticket and advances the generation after clean state. A dirty
recovery write advances the generation if needed before calling IndexedDB `put()` with the live
snapshot, including when Save changed the acknowledged baseline. Once `put()` accepts the request,
the recorder clears the acknowledgement in the same synchronous turn, before the transaction
commits. If cloning throws synchronously, the acknowledgement remains. A stale clean entry that reappears
after a process crash cannot match a newer committed dirty generation: localStorage and IndexedDB
are not assumed to flush atomically.

Listing recovery consumes these acknowledgements in the IndexedDB transaction that deletes
only the corresponding obsolete records at or before the acknowledged generation. This includes
older committed work when rapid Undo/Redo/Undo never committed the intervening dirty generation.
Like a clean recorder snapshot, this retains the live
ticket so a later Save acknowledgement can record newer dirty work without a further edit;
explicit deletion/expiry still invalidates tickets. Listing removes the matching
generation only after commit, including orphan entries; a newer dirty/clean generation survives an older
cleanup completion. Thus immediate Reload and normal browser/Desktop close do not offer the old
record while the 500ms write is still pending. Partial Undo with applied changes retains recovery;
another window's distinct session identifier is unaffected, even for the same path. This is recovery
metadata, not navigation memory or an additional document write path. The optional record field
requires no DB version change or migration; 10-day expiry, restored revision and external-conflict
checks are unchanged.

If acknowledgements cannot be read, listing keeps the records. If an applied edit cannot update its
acknowledgement, recording is cancelled and the existing persistent recovery warning is shown;
new dirty work is never committed behind an uncleared clean marker. A later successful applied edit
can resume recording. IndexedDB delete failure keeps the acknowledgement for a later attempt.
As with existing recovery, storage failure, process crash and OS cache loss are outside an immediate
durability guarantee; normal close guards and last-successful-record limits remain in force.

Each update shares its current applied projection/serialization between dirty reporting and applied-change
notification; the saved baseline is still read live, including after Save acknowledgement. Each applied
edit registers its own barrier ticket in a **barriers-only readwrite** transaction. Ticket acquisition is
not coalesced or deferred to the recording timer: the latest edit must be ordered against cross-window
deletion, even when a pre-clear and post-clear edit share a scheduled write.

Records expire **10 days after the last recording**, at the next startup or list/cleanup operation.
Normal browser/Desktop window close keeps existing records and the normal close guards. Tab
**Don't save**, a successful **Reload** and a clean tab close normally discard the session's record.
While a native quick save remains unconfirmed, these actions skip that discard. A successful
Reload can therefore leave the recovery copy in storage while replacing the editor's contents
and clearing the pending save. Failed Reload retains the record. **Delete record** removes it explicitly.
Deleting, expiring or clearing uses persisted generation barriers in the same IndexedDB transaction as record
removal; a stale queued write cannot resurrect deleted work, even in another window. **Clear all**
removes current records and invalidates scheduled writes. Save, selection, drafts and a timer do not
resume recording; only a subsequent applied edit obtains a new recording ticket. Other open windows'
later applied edits may create new records. Clearing never alters open content or original files.

Tickets have a **10-day wall-clock upper lifetime** from acquisition. A write whose current timestamp
is at least 10 days after acquisition is refused; a backwards correction (negative age) does not reject
an otherwise valid ticket or require another edit for its scheduled recording. Forward corrections can
make expiry due sooner, while backwards corrections can delay it; this is not an elapsed-time guarantee.
For an expired ticket,
only another applied edit acquires fresh permission, not a Save checkpoint. A write requires an existing
stored session nonce that exactly matches its ticket. Deletion removes that nonce atomically with the
record; a later edit registers a fresh nonce. Missing metadata never grants permission, independently of
clock rollback between acquisition and deletion or a suspended writer resuming after GC.
There are no deletion tombstones or expiry watermark. Idle registrations expire on list/cleanup 10 days
after the latest ticket timestamp; a backwards clock cannot shorten their existing expiry. GC removes
expired registrations without advancing the Clear-all generation or invalidating another session's
unexpired pending edit. Never-edited sessions create no metadata on close. Retention is time bounded,
not a fixed byte/count quota; wall-clock adjustments can change when cleanup becomes due.
The current database name and protocol isolate older writers without modifying their records.
Session nonces, the global clear generation and clean acknowledgement checks operate only in the
new namespace described above. Document snapshots are not migrated.
The prior readwrite-count reduction claim (60 to 10) is withdrawn: every applied edit again uses a
write transaction, limited to barriers. Current-document serialization sharing remains unchanged.

Explicit **Delete record** opens the shared Editor Dialog confirmation, identifying the record's
full document path (or Unknown document for malformed metadata) and warning that deletion cannot
be undone. This applies both from the start screen and when opening a matching document, including
incompatible records. **Cancel**, Escape and outside dismissal preserve the record and return focus
to Delete record. Confirmation compares the entire reviewed record with the stored record in the
same readwrite transaction that removes the record and its session nonce. A mismatch preserves
both. If the record changed, the review shows the latest copy and requires fresh confirmation.
If it is already gone, the review closes without revoking a writer's ticket.
**Settings → Clear all** uses the same confirmation surface, identifies all local
records and warns that deletion cannot be undone; cancellation returns focus to its original button.
Cancel receives initial focus; pending deletion disables actions and dismissal. Save, Don't save,
Reload, expiry and the tab-close deletion-retry notice retain their existing behavior. These are
Editor-local interactions, with no Core semantic operation or CLI parity requirement (#382, #379).

Changed-record review: [1440 light](../reviews/assets/recovery-delete-2826/after-1440-light.png),
[1440 dark](../reviews/assets/recovery-delete-2826/after-1440-dark.png),
[1920 light](../reviews/assets/recovery-delete-2826/after-1920-light.png).

Historical deletion captures and nested-dialog evidence: [Recovery deletion evidence](../reviews/editing-session-save-history-2026-11.md#recovery-deletion-evidence-382).

Below the start actions and before recent folders and the sample, a warning section lists records
newest first. Each row shows the document name and path, unsaved changes, recording time and
**Review recovery**. A read failure shows storage guidance even when there are no rows and does
not hide available records. A successful empty list renders no recovery section.

The start list, the Settings recovery count and recovery notifications after Reload follow changes in
other windows sharing the same storage. After a successful record mutation, the recovery BroadcastChannel sends only a change
signal, without document data or identifiers. Visible consumers reread the local list, coalescing
signals received during a read into one follow-up read. Window focus still refreshes the list
when the channel is unavailable. There is no polling. The signal does not authorize deletion or
replace a record under review. [App reset](app-reset-v1.md) removes the Desktop profile after
all windows exit, so the next launch reads fresh storage.

Opening a matching document proposes the latest record. If a recovery review is already open when
an automatic offer arrives, it keeps its current target. The other record remains available on the
start screen. **Not now** keeps the record. **Restore work**
preflights the existing PR1 schema initializer, then moves the selected record transactionally to a
new session identifier before mounting it as unsaved work. A changed/deleted record must be reviewed again;
a dirty or busy open tab cannot be silently replaced. A detached window restores its own document under
the same checks. If another detached window owns the document, that window receives focus instead.
Another live window retains its own session identity and its next edit may record again. No automatic
merge occurs. A Save only deletes its own session identifier, never another window's record.
The restored acknowledged revision still governs Save,
so external edits conflict through the existing Host path.

An incompatible format, malformed checkpoint or unsupported editor schema displays its reason.
Application-owned recovery reasons follow the selected Korean/English UI language, including while
the dialog is open; external engine diagnostics remain literal technical details.
The separately stored plaintext remains available in a selectable text area and **Copy text**;
**Delete record** remains available. There is no migration framework or canonical repair. Clipboard
failure leaves the selectable text intact. **Settings → Saving & recovery** shows the
record count and 10-day retention period and asks for confirmation before clearing all records.
Hover over or focus the information button beside **Recovery records** to read the location, expiry,
deletion rules, exclusions and recovery limits
([1440 light](assets/settings-3004/after-recovery-light.png), [focused details](assets/settings-3004/after-tooltip-dark.png)). Desktop
About/update controls remain Desktop-only.

Newly recorded plaintext copies contain readable text, LaTeX, table cells/captions, Figure captions,
image descriptions/paths and link destinations, without generic internal attribute/mark dumps.
They are content salvage only: no structure, formatting or valid native document is promised, and
they never enter the official Save path automatically. Previously stored plaintext remains verbatim;
no heuristic strips bracketed strings from an old copy, since those may be user text.
Unsupported snapshots do not regenerate missing text from obsolete attributes; only the
separately recorded copy and readable current-schema content are covered.

### Recovery review layout contract

The review prompt wraps full paths with `overflow-wrap: anywhere`, consistently with the deletion
confirmation. The shared Dialog and compact footer controls remain available while comparison loads
or fails. Supported review widths start at 640px (ADR-0010).

**Compare (#655 / #672 / #1201)** lazily loads the shared read-only Visual/Source comparison: the current disk bytes
against the canonical Markdown Save would write after restoring the record. The existing Host
Save/Source replay validates the acknowledged revision from the opening source and `savedEdits`,
then applies the same collected edits through Core. Comparison neither restores the record nor
changes its snapshot, acknowledged revision, local storage or any file. An external disk revision
change is reported; comparison still uses the current disk, and does not merge or bypass Save's
existing conflict protection. Native records default to Visual, with Source available through
the same ChoiceGroup as pre-save comparison. Canonical formatting differences remain visible
in Source with a short notice. Text records use Source and explain why Visual is unavailable.

The Source diff uses jsdiff (`diff`, BSD-3-Clause), with line numbers for disk/recovery, −/+ signs,
word changes, contiguous change-region counts and keyboard-operable Previous/Next buttons.
Navigation focuses and scrolls to the region and wraps at either end. Long lines wrap while the
source pane scrolls vertically; the review grows to at most 72rem and fits the 640px viewport.
Long unchanged ranges are currently retained. CRLF and missing final newlines remain observable.

When restoration/collection or canonical preview is rejected, its reason accompanies a **plaintext
comparison** and Visual is disabled. The disk's existing Core read model is projected with `toTiptapDocument`, then passed
through the exact same `recoveryText` traversal used when recording. Thus both sides use the same
salvage rules (text, atoms, captions, link destinations), rather than comparing Markdown to salvage
text. If the disk cannot supply that read model, the comparison reports its error and retains the
independent plaintext recovery copy. An absent disk file is explicitly identified and the recoverable
side is all additions. Requests show loading and error states, time out after 15 seconds, can be
retried, and are cancelled on closing the view. Restore/Delete/Not now do not wait for comparison.
Diff calculation runs in one request-owned Web Worker, never in a render or `useMemo`. A complete
line diff is computed first. Each removed/added line pair has at most one word-diff call, projected
onto both sides. Optional word highlighting stops for the rest of the comparison when its **total**
100ms budget, 64Ki UTF-16 code-unit allowance, or 8Ki combined code units for one line pair is exceeded.
The library timeout for a word call is at most 10ms and uses the remaining shared word budget.
The UI explicitly says that word highlighting was omitted; line contents, signs, numbers, counts
and navigation remain complete. These text-size guards also bound tokenization before jsdiff can
check its own timeout: the reviewer's 1000-word old/new pair is about 13.8Ki code units and immediately
falls back to line highlighting rather than repeatedly attempting quadratic word matching.

The **whole worker calculation** has a 500ms elapsed budget, including line diff, projection and
word work. Combined input is limited to 1,000,000 UTF-16 code units and 10,000 lines to bound transfer,
allocation and rendered output, while admitting the reviewer's roughly 337KiB per-side document.
Exceeding these limits or the line-diff budget rejects the whole comparison, with a reason rather
than partial line results. An independent **2-second watchdog** terminates the worker even if library
tokenization/search fails to return; this allows four times the compute budget for module startup
and message transfer. The 100ms optional-word allowance is one fifth of the calculation budget, so
word detail cannot consume all the time needed for the complete source comparison.

Reading and calculation have separate loading states. Close, record replacement, retry, completion
and failure all terminate their worker and clear its watchdog. The existing request is aborted too;
a disposed request cannot publish a late result. Buttons/Escape remain on the main thread, including
during calculation or a budget error; the independent plaintext copy remains available. Recovery
format, restoration/Save behavior, Core semantics and CLI are unchanged; this is interface-only work.

Performance regression (#672 review, 2026-10-28): a native `text` code block has 50 lines,
each `Array.from({length:1000}, (_,i) => 'old'+i).join(' ')`, changed from `old` to `new`.
Both sides are about 337KiB. The same controlled Host response and real RecoveryPrompt failed on
`6277ecd`: 10ms heartbeat maximum gap **20,299.8ms**, result ready at **20,299ms**. With the worker,
maximum gap was **59ms**, ready at **107.6ms**, and the omission notice was present. Unit calculation
took about **9ms** and retained both complete sources. These are observed local values, not a speed SLA.
The `recovery` browser regression owns the representative large-input UI measurement and requires
a maximum gap below **500ms** and a complete result below **2s**;
the former allows scheduler/layout variance while rejecting the reproduced 20-second lock-up, and
the latter matches the total worker watchdog. It uses a fixed 2-second observation window and direct
DOM/timing assertions, without a readiness poll or reload. The `recovery-diff` unit regression
independently checks the **500ms calculation** budget and preservation of both complete sources.
These protect different risks: calculation cost, main-thread stalls, and end-to-end completion
including worker loading, transfer and rendering. `pre-save-diff` retains its entry-point, result,
Close/Escape and document/selection/history/recovery-record preservation checks, without repeating
the shared worker/UI large-input performance measurement. A held genuine worker module separately
checks Delete/Escape within 1s, closing/cancellation, and that its late result cannot replace the next
comparison. Oversized input checks retain the plaintext copy and all recovery actions. Production HTTP
recovery also loads the built worker under the Host's existing self-only CSP, without changing headers.
The development adapter explicitly prebundles the lazy worker's `diff` dependency, as it already does
for Mermaid, while leaving browser loading lazy. Cold CI initially exposed Vite discovering `diff`
on the first comparison and reloading the page; its artifact showed the optimizer reload rather than
a performance-budget failure. The existing recovery regression also runs after a forced cold start
to ensure opening Compare preserves the review and applied work without that reload.

Historical layout comparisons: [Recovery review layout (#395)](../reviews/editing-session-save-history-2026-11.md#recovery-review-layout-395).

Verification (2026-10-28, #655 stage 1): the persistent-Chrome `recovery` scenario checks
mixed edits, displayed region count and wrapping keyboard navigation, unchanged records on review,
loading/failure with available recovery actions, external revision warning, same-rule plaintext fallback,
missing file, restore and byte-identical actual Save. The Host test checks bytes/mtime/revision and
acknowledgement preservation, checkpoint replay and refusal reasons; HTTP tests check existing/absent
paths outside allowed Roots. The pre-existing recovery tab assertion was scoped to the Documents
tablist (including hidden document tabs under the modal), excluding Sidebar tabs.

Captures use the same mixed-edit record and selected region, 900px height, DPR 1, zoom 1,
Pretendard UI and Consolas source. Collapsed prompt Before/After uses the same visible path/review
state (record text is collapsed). The four
comparison captures are the same state across viewport/theme. The browser also asserts horizontal
content bounds and footer button bounds at both supported widths.

| Review | 640px | 1440px |
| --- | --- | --- |
| Former prompt (baseline `23d178a`) | [Before](../reviews/assets/recovery-source-diff-655/prompt-640.png) | [Before](../reviews/assets/recovery-source-diff-655/prompt-1440.png) |
| Collapsed prompt, with Compare | [After](../reviews/assets/recovery-source-diff-655/review-after-640.png) | [After](../reviews/assets/recovery-source-diff-655/review-after-1440.png) |
| Source comparison, light | [Capture](../reviews/assets/recovery-source-diff-655/comparison-640-light.png) | [Capture](../reviews/assets/recovery-source-diff-655/comparison-1440-light.png) |
| Source comparison, dark | [Capture](../reviews/assets/recovery-source-diff-655/comparison-640-dark.png) | [Capture](../reviews/assets/recovery-source-diff-655/comparison-1440-dark.png) |

### Recovery regression coverage

`recovery-storage` tests real IndexedDB write ordering/barriers, expiry, stale restore and quota
failure; `recovery` exercises the actual UI and real files, normal page/window lifetime, multiwindow
isolation, conflict, failed Reload, unsaveable content, clearing and plaintext fallback. Run
`pnpm browser:test recovery --screenshots` for review captures in `tmp/296/` at 1440×900 and 375×900.
`recovery-structure` starts with New and title/Enter input, inserts Equation/Table/Figure through
production editor commands, then checks recorded structure, Restore/dirty/Save/Reload, refusal of
unknown deletions, readable fallback and live reason-language changes. `--screenshots` captures its
recovery dialog/fallback in `tmp/331-*.png`. The original Linux #331 record was not obtained;
Windows reproduction establishes the current producer defect and an equivalent record, not the
cause of every historical Save-disabled report or a repair of previously flattened disk text.
`recovery-reload` restores an edit, loses the first quick-save status request and verifies the Host rollback.
It checks the same record after Reload and Save with and without a refused folder move. It restores
the edit in a detached window and returns it to the main window for Save, or reopens the file for recovery.
Its `--screenshots` pass covers both themes at 1440×900 and 1920×1080.
Those Vite checks are distinct from the Host process-lifetime checks below.

Historical structured-recovery captures: [Structured recovery evidence](../reviews/editing-session-save-history-2026-11.md#structured-recovery-evidence-331).

### Recovery durability boundary

Tests wait for the actual expected committed record before forced termination; they establish
last-successful-record recovery, not survival of unrecorded input, power loss or OS cache loss.
Changing HTTP scheme/host/port or browser profile selects different storage; Desktop's stable
origin alone does not share records with HTTP or another profile. Windows observations do not
establish Linux/macOS execution, installed-app upgrade behavior or cross-device recovery.

## Applied content and drafts

Read (#849) is a per-tab, nonpersistent view of applied content. Entering it keeps
unapplied drafts registered and retained by their mounted owners while hiding their
forms; returning to Edit restores them. No content, saved checkpoint, undo event,
revision, dirty state or recovery record is changed by the switch. The existing
tab-row draft status remains. Read cannot Save through the tab button, shortcut,
Command Center or close confirmation; the confirmation retains Don't save/Cancel
and explains that saving requires Edit. Close/Reload/beforeunload still protect
both applied changes and retained drafts. Source keeps its existing applied-only
preview and Save behavior. [Shell](editor-ux-shell-v1.md#read--edit--source-849) owns
the Read interaction boundary.

Undo/Redo from nonediting shell focus (#772) uses only the active editor's applied
history. It neither applies nor discards unrelated drafts; input/textarea/contenteditable
fields retain native Undo, and existing target-change/draft lifecycle rules remain in force.

An open modal isolates native Undo/Redo from outside form drafts (#831), even when
the modal input has exhausted its own native history. Escape dismisses only the
active modal; unapplied source and other outside form drafts remain mounted and
unchanged. See [modal history boundaries](document-editing-v1.md#shared-history-and-editing-boundaries).

Mermaid source and label forms register Figure drafts through the same NodeView draft lifecycle.
Save, Source and tab changes preserve unapplied input and include only applied source; closing
or reloading uses the existing work-loss guards. Preview loading, syntax errors and theme changes
do not change document content or history. Applied source is replayed through Core `updateFigure`
and canonical writing, including caption-only edits, Undo/Redo and reopened documents.

- Empty newly inserted editor paragraphs stay in the session but are omitted from canonical output. New Figures, structurally valid Tables, admonitions, quotes, lists and Equations are saved from insertion, empty or not (#574). Equation Cancel/Escape discards only property drafts and keeps the inserted structure; empty Apply is supported. Empty tables retain their structure, caption and label through Save/Reload, just like existing tables. Filtering is shared by Save collection and dirty comparison. An emptied opening-snapshot paragraph, an empty heading or an invalid table still reports a save error.
- Equation/Figure/Table/section-label/inline-math/link/cross-reference drafts are aggregated by kind and opening-snapshot locator (inline forms also have a stable per-mounted-form identity, so two drafts in one block stay independent); form values remain owned by their mounted forms. Changed property drafts protect tab closing and all-tabs beforeunload, including changed Figure values while Apply validation is pending. Closing one draft does not clear another, including two kinds at the same locator.
- Property Apply (button or Ctrl+Enter on Windows/Linux, Cmd+Enter on macOS within the shared properties form) changes the main editor document. Both use the same validation/error path and ignore submission while busy; composition and Shift/Alt-modified shortcuts do not Apply. Unapplied form values survive keyboard Save and Source switching; neither operation applies them implicitly. Figure/Table/Equation/section-label metadata uses Done or a valid outside pointer click to apply (#791, #788); Escape cancels. Clicking Save outside those forms may complete metadata first, while Save still acknowledges only its submitted applied snapshot. The tab row's draft indicator explains that Save and Source include applied content only. A remaining draft prevents the `Saved` display.
- Link and cross-reference forms (#790) show Apply/Cancel and cancel with Escape within the form. Outside clicks and keyboard focus changes neither apply nor discard their values. Changed URLs/targets use the same standing draft notice and work-loss protection above; unchanged forms alone do not mark a document dirty. Re-entry keeps an existing draft, and a chosen target removed by outside editing stays visible as unresolved. The editor maps the retained link/new-reference range through outside document transactions before Apply. Forms inside endnotes retain their values when that endnote leaves edit mode; input/Apply/Remove wait until its existing Edit action resumes editing, while Cancel remains available, like inline-math properties. Citation forms retain their existing dismissal behavior under the ADR-0008 freeze. These are Editor interactions using existing semantic write paths; no new Core operation or CLI command is needed.
- Explicitly completing or cancelling Equation/Figure/Table/section-label/inline-math properties retains a text selection inside the block, otherwise returning an engine caret after it. Outside pointer completion of Figure/Table/Equation/section-label metadata preserves the clicked focus instead. Typing immediately after Apply preserves the block and its references. Focus restoration itself adds no content or history; see [Continuous editing](document-editing-v1.md#continuous-editing).
- If outside editing splits or deletes a new cross-reference's retained selection so insertion is refused, Apply keeps the form, target choice and registered draft without changing the document. A short error below the target uses the shared field-error/ARIA pattern; Undo or merging can restore the range for a later Apply. Link and new-reference drafts keep their last valid document/range together: valid mappings refresh it, collapsed/invalid mappings preserve it, and an equal document (`doc.eq`, including exact Undo after whole-paragraph deletion) restores that range. The existing bilingual draft notice refers to edit drafts generally, including inline forms.
- A pending Figure, with or without caption or label, is included in Save/Source and restored on Reload. Apply → Undo → Redo restores both the Figure and collected payload. Insertion, Apply and subsequent image connection follow [Figure authoring](figure-authoring-v1.md). Save acknowledgement still covers only the submitted applied snapshot, including when an image is connected while a Save is in flight.
- Save acknowledges precisely the submitted document. Later input or drafts remain dirty. Failure acknowledges nothing. The Host replaces the file through the [File commit](filesystem-host-boundary-v1.md#file-commit-v1) shared with the CLI: it writes a temporary file beside the destination, checks the disk revision again, and renames the completed file into place. A validation, conflict, partial-write or rename failure preserves the original. A file without write permission is refused. Content-operation errors carry their block locator so the Editor can show the submitted block number and reason.
- Source renders applied session content through Core. It can be copied after an external conflict: the Host validates the session's acknowledged revision without writing or requiring the latest disk contents to match. It is never a raw Markdown write route.

Historical property-close and caret evidence: [Save, switching and property interaction evidence](../reviews/editing-session-save-history-2026-11.md#save-switching-and-property-interaction-evidence).

## Save failure guidance (#220, #578 phase 1)

Save reports the first encountered failure in the window [notification center](ui-patterns-v1.md#p07-입력-오류와-알림-센터) (#792). Its short summary shows
the submitted block number/kind (Korean names under Korean UI) and phase-specific guidance.
The original Core/Host reason and correction/recovery action remain verbatim inside keyboard-accessible,
initially collapsed **Technical details**, in both UI languages. The reason identifies the cause;
the separate action supplies the correction without repeating it in the reason. Core-provided
source line numbers survive Host replay and final serialization failures and appear alongside
the submitted block location; they refer to source positions, not current rendered lines.
Editor collection preserves block and, when identified, table row/column coordinates even when
it fails before sending a request.
Host replay carries opening-snapshot locators; the Editor resolves them against the submitted
snapshot, including split paragraphs, inserted blocks and moved table cells. A final Core write
issue refers to the replayed document and is mapped back to that submitted snapshot. Later input
never changes the reported location. Document-wide failures remain document-wide when no
specific location was identified; unknown exceptions offer inspection/reporting guidance rather
than asserting a user-content cause.

The Host returns additive `failure` information (phase/action/location) alongside the existing
`error`/`target` fields. Revision conflicts, file access/write failures and request failures are
distinct from content failures. A missing/unreadable response or invalid acknowledgement leaves
Save unacknowledged and says that the file may already have been saved; inspect the disk version
before deciding to save again or discard/reload. Failures keep local edits, drafts and history.
This phase adds no persistent logs, diagnostics history, report export or automatic retry.

### Refused-block highlighting and navigation (#578 phase 1)

The Editor accepts a **list** of submitted problem locations. Located blocks have a danger-token
red inset stroke with exactly the #469 selection/hover rectangle, thickness and radius, plus a
visible **Cannot save** badge (**저장 불가** in Korean). A located table cell also has a danger
inset stroke covering the current-cell outline, clipped to its table's horizontal scroll viewport. These overlays live outside
the engine content and do not change document geometry, source, selection, history or dirty state.
The error stroke paints above selection and hover: a refused Save needs to remain discoverable
even when the user selects or points at the same block. See [visual contract](editor-visual-language-v1.md#state-rules).

**Go to problem** uses the same block-reveal path as Outline/Tables/Figures: it selects text or an
atomic block using ProseMirror, focuses the editor and scrolls below the measured sticky header.
A located cell receives the caret. Multiple locations expose keyboard-accessible previous/next
buttons and a current/total count. Document-wide/file/transport failures without a block location
have no document highlight or navigation action. Merely displaying errors does not move selection.

Every Save attempt clears the previous highlight list before collection. A failed attempt installs
its submitted locations only if the engine document is still the exact submitted snapshot. Any
document-changing transaction (including another block's typing, insertion, deletion, move,
split/merge, draft attributes, Undo/Redo) clears the whole list and its navigation actions. This
conservative invalidation avoids treating snapshot indices as identity, including edits made while
the Host response is pending. Selection, focus, hover, language or theme changes keep the list.
The alert keeps its submitted location and original diagnostic and asks for another Save to locate
the problem again. Editing a problem therefore clears its stale highlight; the next Save either
locates the remaining failure or clears the alert on success. Dismissing the notification alone does not
acknowledge Save or clear the block highlights. Its hidden state belongs only to this window;
other open tabs keep their failures registered and Go to problem activates the owning tab.
A new failure expands the list without taking focus. Successful Save removes the failure.
The former shell message banner is not also displayed.

Host still stops at its **first** failure. Replay is sequential: label clearing/reassignment,
paragraph merging/splitting, insertion and ordering can depend on earlier results. Continuing
after a failed operation could produce secondary failures or invalid locators; final structure
validation/serialization is document-wide. Collecting independent errors would require a separate
Core-backed validation pass, rather than a small safe continuation of this replay. That Host/Core
aggregation is deferred to a separate step; the Editor does not duplicate Core validation rules.
Phase 2 adds the structured diagnostic guidance below. No new document semantic operation is
introduced, so no new Core/CLI command surface applies.

The reported empty-table case is not currently reproducible (owner confirmation, 2026-10-28).
This phase does not change empty-table admission or saving policy. `save-error` browser verification
instead uses a real empty-heading collection refusal and unpreservable table-cell inline math
rejected by Core/Host, including correction → Save → Reload, cell navigation, and invalidation after
typing/insertion/deletion/move or input during a pending response. Multiple-location controls and
snapshot locator resolution are also covered by Editor tests.

### Diagnostic guidance (#578 phase 2)

For known Core codes the short alert identifies the cause and a user correction in the current
Korean/English UI language. The problem badge shows a compact cause/action in that language;
it stays outside editable content, wraps within the block width and sits above the refusal
stroke so it does not cover the table controls. Stroke/cell geometry, pointer transparency,
reveal/navigation and submitted-snapshot invalidation keep phase 1 behavior. Language changes
reformat both alert and badge without changing document state. Full original English reason
and action remain unchanged in initially collapsed Technical details. No English reason parsing
selects guidance. Unknown/missing codes use the existing phase-specific generic guidance and
Cannot save badge. For `empty-content` on a submitted `footnoteDefinition`, the alert and badge
say to enter text or remove its references and definition together; deleting only the definition
still fails the existing endnote relationship checks. This distinction uses structured block kind,
never English prose. File/revision/transport guidance takes precedence over any content code.

Core owns the [code inventory and collection decision](document-support-v1.md#save-diagnostic-codes-578-phase-2).
Host still reports its first failure. Captures for real empty-heading collection and table-cell
round-trip refusals cover 640/1440px, Korean/English and light/dark in the
[visual evidence](../reviews/editor-visual-language-history-2026-10-30.md#diagnostic-guidance-captures-578-phase-2).

## Switching and recovery

Open from the sidebar and New open a new tab, with no work-loss confirmation because existing
sessions remain. New keeps its filename/location dialog and first-paragraph focus handoff. Failed
Open/New adds no tab and changes no existing editor. The Host-returned normalized path is the
identity; the UI does not guess case folding, aliases or filesystem identity.
An exact request-path match to an open tab's Host-normalized path activates that session without a
Host GET, even if the file has since become unreadable or disappeared. An unmatched spelling still
goes through GET and comparison of the returned normalized path before adding a tab.

Switching tabs never serializes/reparses content or calls `setContent`. The mounted session keeps
content, undo/redo, property draft values (Equation, Figure, Table, section label, inline math, link and cross-reference),
selection, per-tab document-viewport scroll and Visual/Source view. Inline math follows the same explicit
Apply/Cancel/Escape boundary as block properties (#557); outside focus does not dismiss its form.
Hidden tabs and Source hide property portals without discarding their input or stealing focus when
shown again. Link and cross-reference forms follow the same retained draft boundary (#790).
Dirty work alone never blocks Open/New or switching. Open/New and tab switching wait while the
target group's active session is saving, reloading, generating Source or handling assets, while startup/Open/New is
pending, or while the tab-close confirmation is active. Focus can move to the other visible document
while an independent session is busy. These operation guards prevent competing
requests; they are separate from the work-loss confirmation on Close. Inactive editors retain
values but mount no property portals or block
handles, run no geometry observers/outline measurements and cannot autofocus. Form IDs are unique
per mounted view, including identical document-local `sourcePath` values in different files.

Closing a dirty tab or one with unapplied drafts uses **Save / Don't save / Cancel**, following
[ADR-0007 section 4](../adr/0007-editing-session-lifetime.md#4-미저장-작업-처리는-하나의-확인-대화상자를-재사용한다).
When only one tab needs confirmation, the shared modal opens [below that tab](editor-layout-rules-v1.md#tab-close-confirmation-2551)
for the close button, keyboard, menu and command alike. A second click of a fast double-click on
the close button does not dismiss the modal. When several tabs need confirmation, every prompt
in that sequence stays centered in the window, including the last one.

The title **Save changes to “{{name}}”?** names the tab and supplies the accessible name.
There is no description or reserved space by default. Only applicable messages form the
accessible description, one per line, in this order.

- **{{count}} more to review** while other tabs still need confirmation.
- **Switch to Edit to save.** in Read view.
- **Unapplied property drafts won't be saved.** when drafts exist.

Save uses that tab's existing Save path. Failure/conflict keeps it open; a failed Save while closing an inactive tab also shows a named shell error without changing the active tab. Cancel/Escape/outside dismissal
changes nothing and restores the invoking control. Don't save closes without writing and deletes that session's recovery record. Closing the tab discards unapplied property drafts. When drafts exist, the Save button
is labeled **Save applied changes only**. Pending Save disables its actions/dismissal and shortcuts cannot bypass it.

After Save succeeds, the live applied-document comparison is checked again. Newer applied edits
keep the tab open with **Unsaved changes**; no retry or discard is automatic. Drafts alone do not
prevent the explicitly agreed close. Closing a group's active tab selects its right neighbour, otherwise
its left within that group; closing an inactive tab keeps the current active document and scroll.
An empty group closes and focus uses the remaining group. Focus moves to the active tab after a
close. The last document close returns to the start screen and its first action, retaining
the folder tree, display preferences and any Host-provided sample/allowed-root information.

Each group's Save, Source and Reload target its own active tab; Outline and shortcuts target the
focused group's active tab. Reload retains **Keep editing / Discard
and reload** and replaces only that tab's editor after a successful read; a failed read retains it.
Browser `beforeunload` checks every tab plus pending Open/New, including hidden dirty tabs. Desktop
window close retains the native **Close without saving / Keep editing** confirmation for unsaved or
pending work across all documents. Keep editing leaves every session intact; native close adds no
Save all and keeps existing recovery records. Its warning explains that unapplied drafts and changes
after the last successful recovery record may be lost. This differs from the single-tab Close dialog
and its explicit record deletion. Update restart checks aggregate every session's pending work
without adding a dialog to the timed handshake. Before that handshake, the update action can
[save every unsaved tab](desktop-distribution-v1.md#save-before-updating-770) through each session's existing Save.

External changes (#969) are detected in two ways: opened-folder version requests batch
byte revisions for open documents inside that root, without additional periodic requests;
documents outside opened folders are checked once on window focus/visibility return.
Paired return events share one in-flight request and a two-second cooldown. No periodic
loop is added for standalone documents. Unreadable checks leave Save-time protection active.
Late checks cannot replace a newer acknowledged revision or a replaced session.
Own Save, Reload and Host-acknowledged Figure image rename retire the prior observed
revision when accepting their checkpoint; these writes are not external changes.

On an external revision, clean native and text tabs automatically use the existing Reload
path (#1565 decision 2). Unsaved content, unapplied property drafts or pending operations
(including Save) prevent automatic replacement. The live unsaved state is checked again
before accepting the read, so input arriving after detection or during the read is retained.
A missing path (null revision, including rename/delete detection) retains the open document
and uses the existing Reload/Compare notification without an automatic document read.
An opened-folder check (every 2 seconds) that lands while this window's own file operation
(Rename, creation or Undo) or tab restore is in progress is ignored, so that
operation's disk change is not reported as an outside change; the next check reads the paths again.
A pending deletion ignores checks of its own files only.
Focus checks for documents outside the opened folders are not affected.
Reload failure uses the existing failure display and retains the open document.

For tabs with local work, a notification offers Reload from disk and Compare with disk. Native comparison reuses
the #655 applied-content Save preview and source diff; text comparison uses current input
against disk text, captured from the live session when Compare is clicked (including input
typed after the notification). Comparison is read-only and excludes unapplied native property drafts.
Reload uses the existing explicit Reload path, including confirmation before discarding
unsaved content or drafts. No overwrite action or merge is introduced.
The existing Save-time revision check remains the final defense for missed changes: a 409
keeps local work and disk bytes, and offers the same Reload/Compare actions directly.
This adds no Core semantic operation or CLI command and no OS-level atomic compare-and-swap.

Historical switching, dismissal and retained-error evidence: [Save, switching and property interaction evidence](../reviews/editing-session-save-history-2026-11.md#save-switching-and-property-interaction-evidence).

## 최근 문서 (#2873)

화면은 Markdown·일반 텍스트 편집기 탭의 최근 기록에만 [Host의 실제 경로](filesystem-host-boundary-v1.md#recent-document-identity)를 사용한다. 연결 폴더를 거치거나 Windows에서 대소문자·구분자가 달라도 Host가 같은 실제 경로를 돌려주면 한 건으로 처리한다. 새 문서 열기·생성·저장 응답에 실제 경로가 없으면 기존 응답 경로(저장은 요청한 문서 경로)를 쓴다. 탭 표시·열림 판정, 복구, 저장 대상은 기존 경로를 유지한다. 같은 경로는 한 건만 두고 마지막 열기 또는 저장 순으로 최신 10건을 localStorage에 보관한다. Desktop과 브라우저의 origin은 서로 다르며 Desktop 앱 초기화로 해당 프로필의 기록도 지워진다. Host에는 목록을 저장하지 않는다. 본문은 포함하지 않는다.

- `openedAt`과 `savedAt`은 각각 마지막 열기와 저장 성공 시각(Unix 밀리초)이며 기록되지 않은 값은 `null`이다. 명시적 열기(실행 인자·URL·이미 열린 문서 다시 열기 포함)는 열기 시각을, 새 문서 생성은 두 시각을 기록한다. 저장 성공은 열기 시각을 유지하고 저장 시각을 갱신한다. 빠른 저장의 임시 응답(`pendingLocalWrite`)은 시각과 순서를 바꾸지 않는다. 해당 세션이 같은 revision의 최종 검증 성공(`done`과 `verified: true`) 또는 보정 완료(`corrected`)를 확인할 때만 기록한다. 거부·미확정이거나 탭이 닫혀 확인하지 못하면 이전 기록을 유지한다. 다른 이름으로 저장하면 사본 경로의 저장과 이후 열기를 각각 기록한다.
- 복구로 탭을 교체할 때 기존 탭의 실제 경로를 이어받는다. 이미 열린 문서를 명시적으로 다시 열 때 실제 경로를 모르면 기존 문서 조회로 확인해 탭에 기억한다. 복구한 내용은 바꾸지 않으며 확인할 수 없으면 표시 경로로 새 기록을 만들지 않는다.
- 자동 탭 복원, 탭 선택·닫기·창 분리, 디스크 다시 읽기는 기록을 바꾸지 않는다. 앱에서 이름 변경·이동에 성공하면 순서와 시각을 유지하고 경로만 교체한다. 삭제 성공 시 해당 문서와 삭제한 폴더 아래의 기록을 뺀다. 한 건을 직접 빼도 다시 열거나 저장하기 전까지 돌아오지 않는다.
- 같은 창은 변경 알림으로, 다른 창은 storage 이벤트로 다시 읽는다. Web Locks를 지원하는 origin에서는 같은 키의 잠금 안에서 최신 목록을 읽고 갱신한다. 미지원 환경에서는 바로 읽고 쓴다. 문서 작업은 잠금을 기다리지 않으며 기록 손상이나 저장소 오류로 실패하지 않는다.

### 마지막으로 고친 절 (#2874)

Markdown 문서 탭에서 사용자가 마지막으로 편집한 범위의 시작점이 속한 절을 저장 요청 시점에 정한다. 입력 중에는 편집기 메모리에서 변경 위치만 추적한다. 선택 이동, 비서·외부 변경 반영, 열기·저장 정규화는 편집으로 세지 않는다. 일반 텍스트에는 절을 기록하지 않는다.

- 저장 시각과 같은 최종 성공 시점에 같은 실제 경로의 기록을 함께 갱신한다. 요청 뒤의 입력은 다음 저장에 속한다. 사용자 편집이 없는 저장, 실패, 미저장 닫기는 이전 절을 유지한다.
- 창 분리·복귀와 미저장 작업 복구에는 같은 편집기 스냅샷의 `editedBlock`으로 마지막 편집 범위가 시작된 최상위 블록 번호(0부터)를 넘긴다. 이 번호는 함께 전달한 본문에서만 유효하며, 이후 편집이 있으면 그 위치를 따른다. 인계·복구 자체는 최근 문서의 절을 바꾸지 않는다. 편집 위치를 알 수 없으면(필드 누락·범위 오류 등) 저장해도 이전 절을 유지한다.
- `section`은 해당 위치 또는 그 앞의 가장 가까운 최상위 제목을 접힘 기억과 같은 `JSON.stringify([단계, 글])` 문자열로 담는다. 첫 제목 앞이거나 같은 단계·글의 제목이 여럿이면 필드를 생략해 문서 처음을 뜻한다. 최근 문서 기록에는 본문·블록 번호·커서·스크롤 위치를 저장하지 않는다.
- 같은 저장 요청에서 절을 확인하면 편집기에 이미 계산된 자동 번호를 선택 필드 `sectionNumber`(예: `"3.2"`)로 함께 기록한다. 절이 없거나 번호를 쓰지 않으면 생략한다. 번호가 없거나 손상되어도 제목과 시각·경로는 유지한다. 번호는 [시작 화면](editor-ux-shell-v1.md#start-without-a-document-174)의 표시 전용이며, 외부에서 문서를 바꾸면 저장 당시 번호가 현재 번호와 다를 수 있다.
- 다시 찾을 때도 단계와 글이 정확히 일치하는 제목이 하나일 때만 그 블록을 반환한다. 제목이 바뀌거나 사라졌거나 중복되면 문서 처음으로 본다. 필드가 없거나 손상된 기록도 시각과 경로는 유지하고 처음으로 본다. 이어서 쓰기 카드로 연 경우에만 이 조회로 이동하며 일반 열기와 탭 복원의 위치는 바꾸지 않는다.

## Tab navigation memory (#383)

Under [ADR-0007 decision 3](../adr/0007-editing-session-lifetime.md#3-여러-문서를-탭으로-열어-두고-탭마다-독립된-세션을-가진다)
and the owner-approved [#380 decision](https://github.com/litzio/litzio/issues/380),
`litzio.openTabs.v2` in origin-local `localStorage` holds `{ paths, activePath }` plus optional Desktop web tab positions:
Host-normalized document paths in flattened left-to-right group/tab order and the focused active
document path (or null). Each entry in the optional `web` array records an HTTP(S) URL without
username or password, the number of preceding document paths (`after`) and, for the selected
web tab, `active: true`. The same startup precedence, recovery check and exclusions apply.
Restoration interleaves addresses with surviving documents and loads a page only when first
visible. Changing a web address also updates navigation memory. Editor groups themselves are page memory; Reload restores one group.
It stores no content, selection, cursor, undo, session snapshot, Host state or file. This is UI
navigation, not a Core semantic operation; no CLI parity command is needed. Vite, Desktop and HTTP
origins do not share preferences. Disabled/malformed preference storage does not block navigation.

Tab restoration does not wait for opened folders, which restore independently; each document's
bibliography uses the [document read rule](citations-v1.md#bibliography-snapshots-and-limited-formatting-unit-b). Tab restoration keeps the existing loading/operation guard until every
remembered path has been attempted sequentially, then publishes one final tab list. Open/New,
Close and switching cannot compete with pending restoration responses. Cancelled startup sends no
further requests after the current request settles. The Host still validates every read; moved,
missing and Host-refused paths, including plain-text files over the size limit, are quietly omitted; plain-text files and Core-incompatible `.md` restore as [text tabs](document-support-v1.md#text-files-in-the-editor-817). Equal Host-normalized paths get one tab.
The remembered active path is selected when it survives; otherwise the first surviving tab is active.

Restoration alone never writes preferences, including excluded paths and active-path fallback.
Successful user Open/New, Close, recovery Restore and explicit tab selection remember the current
live paths/active path. Even a selection or Open of the already-active tab writes the current list,
so another browser tab's saved preference cannot defeat a later explicit action here. Save, editor
reports, typing and folder-only actions never write tab preferences. There is no storage-event
synchronization or saved-value cache. Closing all tabs remembers an empty list and retains the start
screen on Reload rather than reopening the development sample.

Startup document selection follows the order below. Recovery is a protection check within these
routes, not an instruction to open a recovery record automatically. The Host's pathless response
and the Editor's final visible tabs are separate: HTTP supplies start/allowed-root information;
Desktop supplies its accepted launch document or start/sample information; Vite supplies the
development default. The Editor then applies explicit routing, navigation memory and recovery.

| Startup route | Precedence and result |
| --- | --- |
| Non-empty page `?path=…` | Opens only that explicit path through the Host, ahead of navigation memory. This page query is now consumed by the Editor; previously only the Host API accepted a path query. Failure shows the existing startup error, with no remembered fallback. |
| Desktop `.md` launch argument | The existing first Host response contains that file. Opens only it ahead of memory; a matching recovery record is offered through the existing dialog. A URL path, if present, is explicit in the request and takes precedence over the Host default. |
| Valid tab navigation preference, without an explicit URL/launch document | Restores its list instead of opening a default, after the recovery check below. An intentionally empty or entirely excluded list leaves the start screen with any Host-supplied sample/allowed-root information; it does not fall back to the Vite default. |
| Remembered path has a recovery record | Does not automatically open its disk version, even if the record is incompatible. With no clean tabs, the existing start-screen recovery list is visible. If clean tabs restore and hide that list, the newest matching record is offered in the existing review dialog. Not now retains it. Restore uses the existing explicit flow and creates one unsaved tab. Other records remain available on the start screen. |
| Recovery storage cannot be read | Automatic remembered-tab restoration is deferred for this startup, preserving the existing recovery-unavailable message. Explicit opens remain available. This avoids treating unknown recovery state as clean work. |
| No usable tab navigation preference and no explicit URL/launch document | Uses the Host fallback: HTTP/Desktop have no default document and show the start screen; Vite opens `apps/editor/document/technical-document.md`. This includes first run and missing, malformed or unavailable navigation storage. A matching recovery record is offered for an opened default, just as for an explicit URL/launch document; it does not suppress that document's opening. |

On a [qualifying Desktop update](desktop-distribution-v1.md#installed-version-changes-3096),
the primary window selects [Change history](editor-ux-shell-v1.md#installed-change-history-3096)
after resolving this table. An explicit document, a pending recovery review, the recovery list
on Start or unavailable recovery storage takes precedence. These routes also complete startup.
Closing the automatic tab immediately returns to the restored selection, including a web tab,
or Start if there was none. Restoration and this close never write `openTabs`. A request already
superseded by user navigation cannot replace that navigation.

The pathless Host read retains sample/allowed-root metadata when supplied and identifies a Desktop
launch document. Its failure does not prevent an explicit URL request, or browser remembered-tab
restoration (including an intentionally empty list): the unused development default is not a
prerequisite. Those document requests still go through the Host independently. If the default is
actually needed because no usable preference or URL exists, its failure keeps the existing startup
error. Without a URL, Desktop still requires its first response: a failing launch document must not
silently fall back to remembered tabs. Metadata cannot be invented when that read fails; the
Desktop bridge and every Host request's access validation remain unchanged.

Automatic startup (including an explicit URL/launch argument) leaves navigation memory unchanged
until the next successful user action. Neither navigation restoration nor exclusions write/delete
recovery records. Explicit Open may still open the disk version and offer recovery as before; Restore
replaces a clean matching tab rather than adding a duplicate and refuses to replace dirty/busy work.
The separate record's revision and existing Save conflict checks remain authoritative.

`document-tab-memory` checks actual Reload order and active identity. `document-tab-startup` checks
empty memory, exclusions, held startup responses, aliases, cross-tab preference writes,
URL/Desktop launch precedence and disabled storage.
`recovery` checks clean-tab restoration alongside an unchanged dirty record and one explicit restored
tab; `recovery-structure` retains generated structured-record Restore/Save/Reload coverage.
These browser Desktop checks use the bridge/first-response contract; actual Electron restart and
packaged-platform coverage remain the required Desktop CI boundary.

## Changes before saving (#655, stage 2)

With unsaved applied content or property drafts, **File actions → Changes before saving** and the same Command
center command open a read-only comparison (native defaults to Visual since #1201; text uses Source). The existing TopBar keeps its geometry;
no permanent button is added. Clean documents and pending document operations disable the command.

The command captures the current applied Editor snapshot and acknowledged revision/checkpoint,
using `collectSupportedEdits` exactly as Save does, without `beginSave`, history transactions or
acknowledgement. The existing `document-source?recovery=1` request reads the current disk bytes
and runs `previewSession → saveCurrentDocument → saveEdits` without a file commit. It includes
canonical formatting, CRLF and final-newline changes. Unapplied property drafts are excluded,
just as with Save; the dialog says so. #655 reused the dry run without a new semantic operation;
#1201 adds the separate read-only Core comparison with shared Host/CLI described below.

Recovery and the Source branch of pre-save review share `SourceCompare`: unified line diff, word highlights, −/+ cues,
line numbers, change count and cyclic Previous/Next navigation with focus. Both source views use the same
request-owned Worker, 500ms total/100ms optional word budget, input limits, 2-second watchdog,
word-omission notice and cleanup on completion/failure/close/retry. Pre-save budget refusal asks
the user to narrow the changes rather than pointing at a nonexistent recovery-copy control.

The dialog compares the captured applied state with disk at request time. An external revision
mismatch is explicitly reported; it never acknowledges the new disk version, and Save still
conflicts. An absent file is always reported; the notice says all content is shown as additions only
after a successful diff. Pending calculation or preview/comparison failure retains only the missing-file
fact alongside any failure reason. Preview refusal
shows the original reason and existing Save location/guidance via `SaveDisplayError`; structured
Host failure metadata is preserved by the existing preview response. No empty successful diff
or alternate serialization is shown on refusal. The read-only dialog contains navigation,
retry for read/calculation errors and Close, with no Save or revert action. Close/Escape restores
the invoking focus target. Ctrl/Cmd+S is blocked while the dialog is open.

Visual evidence and capture conditions are recorded in
[the Historical comparison record](../reviews/editor-visual-language-history-2026-10-30.md#pre-save-comparison-655).

## Save shortcut and work-loss protection (#56)

Ctrl/Cmd+S runs the same Save as the button, with the same status, error and conflict messages, and never the browser's page save. It keeps focus, selection and history in the editor. While Open, New, Reload or recovery dialogs or the Settings modal are open it does nothing, as the covered Save button would. The top bar's `Unsaved changes` status is the in-session indicator. The Save button shows the shortcut and declares it as `aria-keyshortcuts`.

Current behavior: explicit Save and separate local recovery of applied work; no autosave or recovery of unapplied drafts. `beforeunload` remains the guard against closing or navigating away with unsaved work. [ADR-0007](../adr/0007-editing-session-lifetime.md)'s independent tabs, shared tab-close confirmation and client recovery are implemented above. Windows Desktop/HTTP persistence and crash checks, their required CI and remaining platform/guarantee limits are recorded in [Host persistence verification](../reviews/editing-session-save-history-2026-11.md#host-persistence-verification-296-pr3). Autosave is deferred (#297).

Desktop update restarts additionally ask the live Editor about every tab's unsaved content/drafts and pending Save/Source/assets/Opening/Creating through the typed bridge. Missing answers, renderer failure and timeout refuse. The window closes normally before the installer starts, preserving `beforeunload` as a second guard. Ordinary quit never installs an update. This keeps explicit Save and the separate client recovery boundary; see [Desktop updates](desktop-distribution-v1.md#update-lifecycle-and-work-protection).

The unload guard reads every registered session's latest rendered state and live dirty comparison. A completed Save must not keep blocking close with the previous Saving state while a passive-effect replacement is pending. The browser regression observes the first Saved DOM commit to protect this boundary without timing delays.

## Bundled Desktop recovery (#1150 ⑤)

Desktop 복구 저장소는 새 UI origin `litzio://app`에 속한다. daemon HTTP origin과
같은 저장소로 간주하지 않으며 과거 origin 데이터를 이전하지 않는다. 앱 번들 UI가
IndexedDB·복구와 편집 세션을 소유하고 Restore·Save·revision 충돌은 기존 HTTP Host와
Core 경계를 그대로 쓴다. daemon 연결 실패는 로컬 복구 기록을 지우지 않는다.

2026-11-04 Windows dev Electron: 새 origin에서 실제 입력·pending Figure → 복구 기록
commit → 앱 강제 종료/재시작 → Restore → Save/Reload, 일반 닫기/재시작 후 외부 변경
409와 원본·복구 기록 보존을 확인했다. native 닫기 답변만 기존 seam으로 지정했다.
기존 packaged 복구 시나리오도 `litzio://app/index.html`과 별도 Host API URL을 단언하도록
보완했으며 패키지 실행은 CI에 맡긴다. 같은 세션의 daemon 재연결/Undo 검증과 별개다.

### #1201 Core comparison foundation

The read-only [Core/Host/CLI semantic comparison](document-support-v1.md#block-semantic-comparison-1201)
is available independently of the Editor. That foundation PR did not introduce UI. The owner-selected Visual UI now reuses
the captured Save replay as described below; recovery reuses it through the same display.

## Pre-save Visual comparison (#1201)

The default native pre-save comparison is Visual; Source remains available through
the shared ChoiceGroup. Recovery uses the same component as described below. The same captured Save replay
still provides current disk source and canonical content Save would write. Neither
switching views nor folding content changes that snapshot, the live document,
acknowledged revision or Save conflict check. Unapplied drafts stay excluded.

Visual calls the [shared Core/Host comparison](document-support-v1.md#block-semantic-comparison-1201)
and uses two **full**, independent `DocumentEditor` read-only preview states. It
reuses the Read schema, NodeViews, typography, numbering and shared Read transaction
boundary. It does not clone a toolbar, attach document-session/recovery/dirty
callbacks, reuse the live state, or splice fake deleted content into the new document.
Editor engine types stay in apps/editor.

Core decides equality and pairing. Editor maps snapshot-local paths to top-level PM
node decorations, adds textual descriptions, and lays the two sides out on one grid.
At widths up to 800px (including 640px), each changed before block precedes
its after block vertically. Unchanged context is displayed once, using the before snapshot;
folding still retains both full editor states. Wider windows show before/disk left and after/Save right.
Added/deleted blocks keep an empty counterpart; the UI never re-pairs ambiguous
Core replacements. Tables, equations, image figures and Mermaid remain whole blocks.
Previous/Next wraps through Core changes and reveals/focuses the selected changed
block; the count is the number of Core changes, not source hunks.

Unchanged runs collapse initially except for one block immediately before and after
a change. The native disclosure button reads “Unchanged N blocks ▸” (ko: “변경 없음
N개 블록 ▸”), exposes aria-expanded, and supports click/Enter/Space and re-collapse while retaining keyboard focus.
Folding is a decoration-only display state: hidden blocks stay in each full editor,
so numbering and references keep the complete document context. View switching
releases both preview editors; reopening Visual resets fold/navigation state.

Descriptions format Core-selected properties from the neutral read models: heading
level, text/marks/link destinations, image path, equation/Mermaid source and captions.
Each changed pair has one short shared summary; detailed before/after values use
the existing Tooltip. Above 800px, column names appear only in the headers. At 800px and below, column headers are hidden and each changed block shows its side label directly above its content. Unchanged context has no side label, and identical document titles are displayed once. The Korean Visual choice reads “Visual 비교” (#1499). Before and after
reuse Source's removed/added surface colors and explicit `−`/`+` markers; navigation
outlines both corresponding blocks. The change count uses locale plural rules and
incorporates the current position when there is more than one change.
Long values retain their beginning/end with an ellipsis; Source is the full fidelity
comparison. Frontmatter changes are announced separately and refer to Source.
Assets resolve through the captured Host client and document path. They use current
Host files; historical image bytes are not preserved and past pixels are explicitly
unverified. Both comparison editors also receive the active Read view's captured
bibliography resource context, preserving citation readiness and derived References.
The `.bib` file is outside the save target; historical `.bib` contents are not
preserved. The information-icon Tooltip explains the read-only scope and both
resource limitations. No historical-resource restoration is implied.

Missing disk files and text sessions explain that Source must be used. Core/transport,
image/equation/Mermaid preview failures, failed PM path mapping or renderer exceptions display a reason and
switch to Source rather than silently certifying a failed Visual. There is no local
Host replay fallback. Host request timeout is 15 seconds; closing aborts the request,
terminates the source worker, disconnects the preview observer, destroys both editor
instances and releases their NodeView async effects. The shared Read boundary rejects
all content transactions; input/paste/Undo cannot mutate snapshots. Ctrl+S is also
stopped at the comparison surface, and existing modal Save protection stays intact.

Visual currently allows at most **1000 total before+after blocks** before constructing
two NodeView trees. When the edited snapshot alone exceeds this limit after excluding
session placeholders, Save and recovery start in Source with the same warning and
skip the Visual request. Otherwise the combined count is checked on the response.
This conservative provisional rendering limit is separate from
Core and source diff budgets; large-document render latency is not guaranteed. It
does not weaken source limits or admission. Exceeding it explains Source fallback.

Verification: existing pre-save browser scenario checks Visual/Source, paired geometry
at 1440/640, disclosure keyboard interaction, input/paste/Undo/Ctrl+S document/disk/
recovery invariance, instance destruction, request abort on close, and explicit
transport-refusal, failed path mapping and KaTeX NodeView-failure fallback. The
existing bibliography scenario verifies both comparison citation states and
References against the active Read context without writing Markdown or `.bib`.
Pure layout tests protect unchanged context around
insertions/deletions without repeating Core semantic tests. Existing Read-view,
external-change and text-mode regressions protect surrounding behavior. Captures
are manual `pnpm browser:test pre-save-diff --screenshots`, separate from CI success
runs, at `tmp/pre-save-diff/visual-{1440,640}-{light,dark}.png`.

## Recovery Visual comparison (#1201)

Recovery Compare reuses `SourceCompare` / `VisualCompare` from pre-save review; no
second diff engine or projection is introduced. The left snapshot is the current
disk file and the right **Recovery preview** is the existing restore-then-Save dry
run. The Core comparison operation, full independent Read editors, folded unchanged
context, shared per-pair descriptions, Source −/+ colors/markers and responsive
1440/640 layout follow the pre-save contract above. The information Tooltip is also
shared and identifies the last recorded applied content and resource limitations.

The dry run keeps the recorded opening revision/source/savedEdits and the existing
Core collector. Revision mismatches remain visible in both views and never advance
an acknowledgement. A restoration/collector/Core refusal keeps its reason and
plaintext fallback, disables Visual and selects Source. Missing disk, text sessions,
transport/parse/preview/mapping errors retain the existing reasons and Source
fallback. The independent plaintext copy and Restore/Delete/Not now remain available.

A comparison captures the current connection client at mount; dry-run, semantic comparison
and image URLs use that same client and recorded document path. Unknown or
unavailable Hosts fail rather than using local files. Native records carry the
declarations but no `.bib` bytes. Comparison uses the existing Read bibliography
request with the current disk revision, read by the document rule, and passes the
same returned context to both Read editors.
Unavailable or changed resources remain unverified under the existing citation
policy. Historical images and `.bib` contents are not preserved or reconstructed.

Comparison never restores a tab, registers a session, saves, records recovery or
changes dirty/checkpoint state. Hiding Compare, changing views and closing the
review release the shared editor instances, observers, NodeView effects and worker;
closing also aborts the dry-run and optional bibliography request. No data migration,
new Host operation or CLI command is needed: the existing dry-run and Core/Host/CLI
comparison are reused unchanged.

The existing recovery browser scenario verifies Visual/Source, 1440/640 pair layout,
input/paste/Undo/Ctrl+S rejection, document/disk/record/session invariance and editor
destruction. Existing revision, Core-refusal, missing-file and source-worker budget
checks remain. Bibliography covers the document read rule and current dependency
context. Captures are manual only:
`pnpm browser:test recovery --screenshots`,
`tmp/296/visual-{1440,640}-{light,dark}.png`.

Manual Windows persistent Chrome captures use the existing native technical fixture,
with a recorded heading edit, removed paragraph and appended paragraph. Core leaves
the adjacent ambiguous heading/paragraph replacement as removed+added; the display
preserves that result. The comparison pane scrolls, retaining the existing plaintext
copy and recovery actions outside it. No extra screenshot traversal runs in CI.

| Width/theme | Recovery Visual |
| --- | --- |
| 1440 light | [Capture](assets/visual-compare-1201/recovery-visual-1440-light.png) |
| 1440 dark | [Capture](assets/visual-compare-1201/recovery-visual-1440-dark.png) |
| 640 light | [Capture](assets/visual-compare-1201/recovery-visual-640-light.png) |
| 640 dark | [Capture](assets/visual-compare-1201/recovery-visual-640-dark.png) |

## Document read lifetime and Host isolation (#1243)

Explicit Open is owned by App per destination group with its captured HostClient and path.
It does not acquire the window operation lock or disable other groups’ tab navigation, Open or Save.
Selecting a tab, opening another document in that group, closing its tab, or choosing Cancel
in the existing notification cancels the pending Open. A superseded response cannot admit a tab.
File rename/delete invalidates pending Open on the same path before any asynchronous work,
including descendant paths for a folder target.
A failed or uncertain mutation does not revive an invalidated read; opening again is explicit.
Document GET and its bibliography read share a 15-second timeout and AbortSignal.
Mounted native/text sessions cancel their reads on disposal; startup restoration cancels on effect cleanup.
Save remains session-owned, never automatically retries, preserves uncertain acknowledgements,
and keeps input entered after submission unsaved. The opening HostClient remains fixed for the session.

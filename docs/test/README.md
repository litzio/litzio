# Verification

변경 유형별 로컬 최소 검증과 CI에 맡길 범위는 [CONTRIBUTING](../../CONTRIBUTING.md#verification-matrix)을 따른다. 관련 패키지 테스트·browser 시나리오 지정 실행을 우선하며, 영향 범위가 여러 계층에 걸치는 경우가 아니면 전체 `pnpm test`·전체 `pnpm browser:test`는 로컬 필수가 아니다. PR의 필수 CI 통과와 실제 Save → Reload·Visual Before/After 등 고유 위험 검증은 유지한다.

`metadata-popover`는 #1626 공통 속성 팝오버의 고유한 배치 위험을 보호한다. 실제 Mermaid 결과와
첫 cold 썸네일 응답·decode를 mouse down/up 사이에 완료시키며, 두 방향·1440/640에서
Done 한 번의 클릭과 위치를 확인한다. 다섯 종류의 DOM/Tab 순서,
방향 전환 뒤 같은 필드·focus·선택 범위, resize/그룹 경계와 긴 오류/Advanced의 스크롤을 검증한다.
문서 의미·저장 재실행을 복제하지 않으며 기존 figure/mermaid/property-drafts 등이 계속 보호한다.
촬영은 별도 수동 [capture script](../design/assets/metadata-popover-1626/capture.browser.js)의
`metadata-popover-capture --screenshots`로만 한다. 이 이름은 stable CI 목록에 들어가지 않는다.

Last verified: 2026-12-31 (local recovery-reload scenario, capture pass and browser fixture registration).

브랜드 기본값과 대체 브랜드 CI는 [패키저 안내](../guides/branding.md)를 따른다. #859 이전 공개 Beta는 옛 식별자이며 새 Litzio 빌드로의 업데이트·데이터 이전 대상이 아니다. 실제 GitHub 업데이트 검증에는 같은 새 브랜드의 공개 버전 두 개가 필요하다.

검증 이력은 [별도 기록](../reviews/verification-history-2026-11.md)에 보존한다.

## 자동 검증

저장소 루트에서 변경 유형에 필요한 명령을 선택한다. 패키지 선택 실행은 예를 들어 `pnpm --filter @litzio/core test`를 사용한다.

```bash
pnpm install --frozen-lockfile
pnpm docs:check
pnpm typecheck
pnpm test
pnpm --filter @litzio/editor build
git diff --check
```

`pnpm test`는 Plugin SDK, Core, File commit, CLI, Editor, Desktop suite를 모두 실행한다. 개별 테스트 개수와 이름은 계약이 아니며 package scripts와 test runner가 source of truth다. 문서 checker 자체를 바꾸면 `pnpm exec tsx --test scripts/check-docs.test.ts`도 실행한다. Authenticode의 실제 검사는 Windows job에서 실행한다.

[업무 흐름 검증](../design/workflows-v1.md#검증)에서 단위·화면 검사 범위와 Vite 기본 실행 및 HTTP 모드의 CLI 등록 시험 방법을 확인한다.

PR과 merge queue는 품질과 Linux unit foundation·editor를 실행한다. 변경 경로에 따라 PR은 Linux Editor browser·Linux/Windows HTTP·Windows Desktop 패키지와 제거를, 큐는 Windows unit foundation·editor를 추가한다. 전체 main fallback은 두 이벤트의 검사를 모두 실행한다. PR의 수동 Windows CI 실행 경로는 없다.

CI quality는 문서 전용 PR과 merge group에서 문서·checker tests, diff/whitespace, issue 정책, AI provenance validator·event commit 검사와 경로 분류 회귀만 실행한다. 제품 테스트·typecheck·Editor build는 생략한다. `node --test scripts/ci-quality-mode.test.mjs scripts/ci-execution-policy.test.mjs`는 PR merge-base diff와 group 전체 base..head diff, 문서·Editor·설치기·lockfile·다중 PR·삭제/rename·diff 실패, main push의 같은 SHA 성공 run 재사용/API 실패 fallback, aggregate와 캐시 갱신 조건을 검증한다. queue head별 CI가 서로 취소되지 않는지도 검사한다. smartquotes 대형 패치 검사는 기본 Core suite에서 분리한 `pnpm --filter @litzio/core test:smartquotes`이며 의존성·patch·parser 경로 변경 때 선택한다. 정확한 allowlist·실행 조건·캐시 key/scope는 [Verification matrix](../../CONTRIBUTING.md#verification-matrix)를 따른다. 로컬 probe와 PR CI만으로 실제 merge_group 실행을 검증했다고 보고하지 않는다.

병합은 [독립 승인 후 merge queue 절차](../../CONTRIBUTING.md#review-and-sequential-merge)와 [Enqueue 명령·상태 확인](../../CONTRIBUTING.md#enqueue)을 따른다. Queue는 최신 main과 합친 결과의 전체 diff에 경로 규칙을 적용하고 필수 검사 `Core, CLI, Editor, and browser regressions`를 보고한다. `node --test scripts/commit-provenance.test.mjs`는 PR 고유 commit과 agent 작성 merge 검사를 유지하면서 GitHub 생성 queue merge는 건너뛰는지 확인한다. Queue 실패는 artifact부터 조사한다. Queue는 2026-10-26부터 활성화되어 있으며, [#537 검증 기록](https://github.com/litzio/litzio/issues/537)에 [PR #543](https://github.com/litzio/litzio/pull/543)의 실제 [merge_group 실행](https://github.com/litzio/litzio/actions/runs/40313330979)과 queue 병합 결과가 있다. 이후 PR도 해당 queue head의 실제 실행 결과를 확인하며, 로컬 probe와 PR CI만으로 실제 queue 병합 성공을 주장하지 않는다.

## Browser regression

CI 경로 정책은 `packages/plugin-sdk/**`를 알려진 패키지로 분류한다. Markdown 단독 변경은 제품 quality만 유지하며, 그 외 변경은 PR의 품질·Editor browser·HTTP·Desktop package·대표 제거와 큐의 품질·단위 시험를 유지한다. `vite-plugins`가 코드 화면 fixture를 켜고 끄며 화면 코드 fixture를 사용하므로 browser도 실행 소비자다. HTTP에서는 화면 코드·설정·secret·공용 저장을 검사한다. SDK 경로의 전용 변경은 `package.json`을 포함해 제거 전수·레이아웃 전수를 선택하지 않는다. 설치 구성 파일의 기존 전체 제거, 혼합 변경의 합집합, unknown·판정 실패의 전체 실행은 유지한다. 이 범위는 PR/group 단독·혼합 정책 테스트와 실제 workflow 집계 선택식 대조로 보호한다.

```bash
pnpm editor                          # 별도 터미널, 개발 서버
pnpm browser:test                    # stable 전체, 실행별 빈 포트의 소유 서버
pnpm browser:test save-session       # 관련 시나리오만 선택
pnpm browser:test --shard=1/8         # CI의 8개 shard 중 하나
```

CI의 8개 shard는 stable 목록을 순환 분배하며 각 시나리오는 전체 shard에서 정확히 한 번 실행된다. `pnpm --filter @litzio/editor exec tsx --test test/browser-fixtures.test.ts`가 누락·중복·빈 shard 없이 분할되는지 검사한다. CI 로그에는 각 shard의 시나리오 배정이 출력되고 실패 artifact는 `editor-browser-ci-logs-1`부터 `editor-browser-ci-logs-8`까지 구분된다. 로컬에서 전체를 분할 실행하려면 `1/8`부터 `8/8`까지 순서대로 실행한다.

CI와 Desktop 릴리스는 같은 stable 목록을 사용한다. 최근 CI의 시나리오별 실행 시간 중앙값이 긴 순서로 예상 합계가 가장 작은 shard에 배정하고 목록에 교차로 기록한다. Playwright 다운로드 캐시와 매번 Chromium 설치 검증은 유지한다.

runner는 원본 fixture의 scratch 사본을 준비한다. `file-actions`의 실제 파일 삭제·이름 변경은 저장소 밖 OS 임시 폴더의 실행별 사본에서만 실행하며, runner의 `/api/file` guard가 저장소 내부 경로를 거부하는지도 확인한다. runner가 종료될 때 자신이 만든 사본을 정리한다. 테스트 실행을 위해 `apps/editor/document/`나 `apps/editor/test/browser/fixtures/`의 원본을 직접 수정하지 않는다. fixture 자체를 바꾸는 작업이라면 의도한 변경으로 검토하고 관련 regression을 실행한다. Windows에서는 [persistent profile과 session 규칙](../contributing/windows-browser-automation.md)을 따른다. 작업 후 직접 시작한 서버와 세션을 종료한다.

`numbering-mode`의 언어·너비별 촬영 순회와 `document-scroll`의 geometry 상태별 PNG는 각각 `pnpm browser:test numbering-mode --screenshots`, `pnpm browser:test document-scroll --screenshots`에서만 생성한다. 기본 실행은 번호·Undo·Save/Reload와 scroll geometry·wheel·keyboard·drag·source·print 단언을 유지하며, 실패 진단 캡처도 유지한다. 성공 캡처 전용 CI 업로드는 하지 않는다.

### Browser timeout policy

The [shared config](../../apps/editor/test/browser/playwright.config.ts) sets a default scenario timeout of
120 seconds. Only `http-plugins` [overrides it](../../apps/editor/test/browser/scenarios.spec.ts) to
180 seconds. The default timeout for actions, waits and navigation remains 15 seconds in both cases.
Both persistent-context launch paths
explicitly apply the configured defaults before creating pages: the worker session in
`scenarios.spec.ts` (startup, scenario and secondary tabs in Editor and HTTP modes), and every
crash/restart context in `http-recovery.spec.ts`. `use.actionTimeout` alone is not relied on for the
worker-owned context. Navigation has its own default so `goto`/`reload` cannot inherit an unlimited
navigation setting. `waitForFunction`, locator `waitFor`/actions and page response/event waits use
the context action/wait default ([Playwright API](https://playwright.dev/docs/api/class-browsercontext#browser-context-set-default-timeout)).
Auto-retrying `expect` assertions retain Playwright's existing 5-second default. Explicit per-call
timeouts take precedence. Fixed `waitForTimeout` delays and arbitrary JavaScript promises/evaluations
are not bounded by the action default; the scenario limit remains their backstop. Retries stay at 0;
shard assignment and CI job limits are unchanged.

Measurement basis for [#549](https://github.com/litzio/litzio/issues/549), 2026-10-26:

- The five most recent successful master CI runs were read with `gh run view --log`:
  [40315514715](https://github.com/litzio/litzio/actions/runs/40315514715),
  [40314149215](https://github.com/litzio/litzio/actions/runs/40314149215),
  [40310266799](https://github.com/litzio/litzio/actions/runs/40310266799),
  [40307984898](https://github.com/litzio/litzio/actions/runs/40307984898), and
  [40304484272](https://github.com/litzio/litzio/actions/runs/40304484272).
  Across 310 passing test results (58 Editor scenarios plus HTTP Host and crash recovery on both
  OSes per run), the maximum was `folder-memory`, **58.8 seconds**, in 40304484272.
  HTTP crash recovery peaked at 18.0 seconds across the same runs.
- A temporary Playwright reporter recorded `onStepEnd` durations for `pw:api` and `expect` steps,
  including each step's scenario, location and error, and `onTestEnd` scenario durations. A Windows
  `pnpm browser:test` baseline at `ab922e2` passed **58/58**; its longest condition wait was
  `table-authoring`'s notice-detach `locator.waitFor`, **5.372 seconds**, and its longest scenario was
  `folder-memory`, **64.752 seconds**. With the new defaults, `editor-shell`, `table-authoring`,
  `folder-memory`, `equation-insertion` and `desktop-updates` passed again. The maximum condition wait
  was **5.445 seconds** (the same notice), so 15 seconds provides about 2.75 times that duration.
  `folder-memory` took **84.484 seconds** on this run, so the final 120-second scenario budget leaves
  **35.516 seconds (42%)** of margin over the largest local or sampled CI result. These are observed
  runs, not a guarantee about future machines. No global wait increase is used to fit that scenario.
- The production `pnpm browser:test http-host` run passed **2/2**, including real browser crashes
  with the same persistent profile, Restore, Save/Reload and external conflict. The longest HTTP
  condition wait/assertion was **0.888 seconds**; crash recovery took 6.311 seconds and `http-host`
  took 5.596 seconds. Fixed 15-second `Promise.race` guard timers in tab/folder tests and an
  11.278-second recovery-storage evaluation were recorded separately; they are not condition waits
  controlled by the context default.
- No wait needs a new longer override. The existing 30-second `waitForFunction` overrides in
  `equation-insertion` (focus handoff) and `desktop-updates` (first Saved commit) completed in
  **2 ms / 1 ms** in the baseline; both now use the 15-second default and passed the targeted rerun.
  Other existing explicit per-call budgets and all assertions remain unchanged.
- A temporary `timeout-proof` scenario created a **secondary page** from the shared context and
  awaited `waitForFunction(function issue549NeverReady() { return false; })` with **no timeout option**.
  It failed at that wait after **15.011 seconds** with
  `TimeoutError: page.waitForFunction: Timeout 15000ms exceeded.` and
  `evalmachine.<anonymous>:5:17`; the entire failed test, including setup and diagnostics, took
  **16.675 seconds**. This also verifies that newly created tabs inherit the default. The temporary
  scenario and measurement reporter were removed before commit. The normal targeted cases passed
  even under the provisional, stricter 90-second scenario budget; final-head CI verifies 120 seconds.

### Scenario helpers

The shared `reloadDocument` helper waits for the File actions menu to detach and the loading dialog to close with focus returned to File actions before callers focus the editor (#422). For a dirty tab it instead waits for the interactive discard confirmation to receive focus; the caller still chooses the answer. Tests that hold a Reload response must release it before awaiting the helper's completion.

`waitForEditorFocus(page)` waits for the active EditorView's actual focus after a form disappears.
`bibliography-connection` uses it before Undo after citation Remove: removing the form and updating
References does not mean Tiptap's queued focus callback has run. Reload's interactive-prompt branch
also requires an **open** popup (`data-open`); a closing popup may still contain focus and enabled
buttons before its final focus handoff. `citations` holds that handoff and verifies the helper
remains pending before checking the unchanged canonical-byte assertion (#489).

The citation-Remove gate explicitly checks that the focus helper's promise is still pending while
BODY has focus, before releasing callbacks. Replacing that helper with a resolved promise must fail
this same assertion; releasing focus before Undo alone does not prove that the helper waited.

`layout-rules` waits for Settings' language select to receive actual focus before changing the
language and pressing Escape, then for the dialog to detach and its Settings opener to regain
focus (#541). It uses Playwright's shared `expect(locator).toBeFocused()`; `waitForEditorFocus`
checks an EditorView, not a shell control. The 640px regression holds the real initial
focus call and verifies that readiness remains pending before releasing it. It neither focuses
the select early nor reopens a sidebar accidentally dismissed by Escape.

### Native focus selection regression (#542)

**Classification: product defect.** The earlier test-readiness diagnosis was incomplete.
A real code-block click followed within 300ms by Command center → Escape can replace the
retained code selection with H1 position 1, before further input. Typing even hundreds of
milliseconds later then edits the title. Waiting for a native code caret after Escape cannot
repair that lost engine selection; that wait has been removed.

Base UI returns focus through the editor DOM element's native `focus()`. Chromium puts a
native caret at the document start. ProseMirror's existing start-of-document heuristic ignores
resets within 300ms of a pointer/touch, including a click **before** the dialog opened. This
age condition is upstream, not an addition from #495. If the observer accepts the reset first,
the later 20ms check only restores the now-wrong H1 selection. The pinned engine patch now
writes its retained selection synchronously in the focus handler, before a later
`selectionchange` invokes `DOMObserver.flush()` and can adopt the browser caret. `stop()`
itself takes queued records, disconnects, and may schedule a flush after 20ms. The #144 key
counters and #495 later-pointer/touch guard remain unchanged.

`citation-authoring` uses an actual code click, awaits only the initial click's native/engine
caret agreement (#416 is separate), opens the center immediately, escapes, and types ` /`.
Both cases require pointerdown-to-shortcut age strictly below 300ms, but that alone does not
prove synchronous restoration: a slow dialog can move the later observer flush outside the
upstream click window, where its old heuristic can restore the caret. The test therefore
records selection snapshots within the **same root focus event**. Its capture listener must
observe a native document-start caret while the engine still retains the clicked code caret;
its non-capture listener must observe native/engine agreement at that code caret. ProseMirror
registers its non-capture listener at view creation, before this test's listener; capture runs
before it at the target and registration order puts the second snapshot after it. Later
selectionchange/flush or timers cannot repair the recorded snapshots.

The test also requires selection retention **before** input, literal `Code. /` in the code block
and no slash menu. The second case holds the engine's real 20ms check until after typing;
this does not hold the observer's direct start-caret heuristic or DOM-selection adoption.
There is no post-Escape caret polling, selection assignment, sleep, retry or timeout increase.
The earlier master/fix comparisons (shortcut 91ms/64ms versus 100ms/49ms) remain historical
evidence of the user-path defect, not proof that shortcut age bounds the later flush.

With only the synchronous focus write removed, fresh fast and delayed-dialog controls both
passed the capture precondition (engine code position 143, native position 1), then failed the
same-event post snapshot (native still 1). A temporary 400ms dialog delay exposed the old
test's gap: shortcuts at 69ms/58ms, direct heuristic flush at click age 575ms/547ms (focus age
8ms), and all later code-text/menu assertions passed, including with the 20ms check held.
Restoring the write passed both fast and delayed controls with native/engine position 143
inside that same event. Diagnostic delay, runtime markers and logging were removed afterward;
the committed regression observes the real fast path without injecting timing or selection.

`focus-caret` records the browser's initial focus caret in capture phase, before the engine
synchronizes it. Its existing caret-key, modifier and delayed-restore assertions stay intact.
`document-title` retains the forced later-pointer regression from #495. `command-center`
also checks that the shortcut-guide dialog's Escape, Close and outside dismissal preserve
the retained engine selection as well as the existing focus/content checks.

#### Focus audit and product judgement

The retained engine selection is authoritative when focus returns. A real pointer focuses
contenteditable before placing its new native caret; later pointer/touch selection is still
protected by #495. Assigning a native range in an unfocused editor is a test setup operation,
not that pointer path. `figure-authoring` now clicks its Copy source and uses the shared focus
helper before assigning the range. CI run 40318255136 had assigned the range at
11:54:46.238 while the file tree had focus; the editor focused at 46.253 and correctly restored
its engine selection, so the old selected-text wait hung. A helper alone cannot create focus
when the file tree retains it; the real click is required. All rich Copy/Paste assertions remain.

The audit searched all 59 browser-scenario files for native Selection writes and dependent keys
around admission, dialog/form close and tab switches. `citation-authoring` also now waits for
Citation Remove's queued Tiptap focus before Undo (#421's separate Redo cause is not claimed).
The other native-range Copy setup, `table-cell-editing`, already edits a focused cell before
assigning its Copy range. Source/footnotes PRE selection is read-only and outside the engine;
quiet-document/visual-states ranges only measure geometry; focus-caret writes are intentional
restore probes. The remaining reads and native-key setups already use real clicks, synchronous
engine focus, or observable caret readiness. Immediate handoff regressions in new-document,
command-center, property-drafts and continuous-editing remain immediate. Toolbar pointer
buttons prevent mousedown focus loss; keyboard return checks already wait for editor focus.

Electron removes its application menu and has no `findInPage`/`stopFindInPage` integration.
The authorized headless Chrome runner did not open native find UI for Ctrl+F (typing edited
the scratch document), so native Chrome find-bar compatibility is **not verified**. A separate
`window.find()` API probe from an unfocused shell control returned a match and focused the
editor, but focus restoration retained the engine caret instead of that programmatic range.
This is a non-pointer selection-before-focus producer; it is not a verified native find-bar
user path. No browser/Electron find feature or compatibility guarantee is introduced here.

**#502 remains open.** Reference navigation already dispatches a table NodeSelection and calls
`view.focus()`. The #502 report records resets 382ms/866.5ms after focus; this change acts only
on a real focus event and does not filter later native selection changes. Passing the existing
table-authoring scenario does not establish that the unexplained late NodeView reset is fixed.
No broad `nodeReset` guard or #502 resolution is claimed.

`link-authoring` reports a missing selection toolbar within 15 seconds, including the scenario phase, requested range and actual ProseMirror/DOM selection.

### Scenario coverage

`pnpm browser:test caption-selection` separates wrapper wiring from shared input
contracts (#1009 F06). All four hit areas of each Figure variant, Table caption,
code block and editable endnote retain triple-click selection, replacement and
neighbor-preservation assertions with a representative character. The text hit area
of image Figure, Table, code and endnote additionally checks Backspace, Delete and
clipboard paste: 44 click/input cases replace the former 100-case product.
Rich-caption drag replacement and native paragraph/cell triple clicks remain.

The image Figure runs all six Chromium Korean composition endings (plain, Escape
and Backspace with cancellation/commit). Mermaid, Table and pending Figure each
retain commit and Escape cancellation, giving 12 paths instead of 28. Every path
checks DOM/model/contentDOM consistency immediately after composition, two frames
later, surrounding content and one-step Undo/Redo. Each of the four NodeViews saves
and reloads both committed and cancelled content. CDP composition does not verify
the Windows OS candidate UI; that remains a manual check in the
[Test Guide](TEST_GUIDE.md).

`table-authoring.test.ts` owns the shared whole-rich-caption `beforeinput` and
composition-start transaction contract for Figure and Table: text/replacement
input, backward/forward deletion, neighbor preservation and one-step Undo. Browser
tests retain the real DOM range, wrapper event wiring, clipboard and native
composition lifecycle risks that this headless test cannot prove. No new runner,
retry or timeout override is used.

`read-view` (#849) verifies native Read/Edit/Source controls and commands, blocked input,
clipboard/drop/assets/history/Save/explicit transactions, retained source/metadata/inline
and link drafts (including a late image-validation response), unchanged recovery/revision,
native copy, block/text keyboard navigation, hover, reading previews, Outline, tab/group
independence and close/reopen protection. `pnpm browser:test read-view --screenshots`
adds manual 1440px light/English, 640px dark/Korean, split-group and paired tab-control
captures under `tmp/read-view-849/`. Its browser uses the checkout's persistent profile.

`source-view` checks canonical/applied content, Save/Reload and retained Visual drafts/history. At 1440/640px it also checks long paragraphs and unbroken URLs for horizontal overflow, one number per source line, continuation alignment, unchanged source/disk/dirty state, and exact native selection/Copy (with Chromium's existing terminal-newline omission). `pnpm browser:test source-view --screenshots` adds manual-review captures under `tmp/source-wrap-captures/`; screenshots are not pass/fail assertions.

`command-center`는 상단 검색창의 취소·포커스 복귀, Ctrl/Cmd+/·명령 전용 모드와 Ctrl/Cmd+P 인쇄 통과, IME와 모달 단축키 경계, 문서 전환 시 미저장 내용·선택·history·속성 초안 보존, 기존 명령의 실제 Save → Reload와 저장 중 제한, 같은 파일명 구분 및 한영 검색을 검증한다. `link-authoring`은 Ctrl/Cmd+'로 기존 링크 폼 열기·적용, 실제 Save → Reload와 이전 폼의 지연 포커스 회귀도 검사한다. 단축키·표시·ARIA와 후보별 Chrome/Edge 자동 검사 방법은 [shortcut contract](../design/editor-ux-shell-v1.md#shortcut-contract-381)에 있다. `pnpm browser:test command-center --screenshots`는 1440/1280/1024/768/640px 진입점·검색창과 한국어 검색 화면을 `tmp/command-center/`에 저장한다. `localized-samples`는 Command Center와 시작 화면에서 UI 언어에 맞는 샘플이 열리는지, 샘플 이미지·Mermaid가 로드되는지 확인한다. `pnpm browser:test localized-samples --screenshots`는 1440/640px 샘플 문서와 그림을 같은 폴더에 저장한다. `layout-rules`는 모든 지원 폭에서 제목 줄 40px와 탭 줄 33px로 고정된 두 줄 배치, 제목 줄 검색의 가운데 정렬과 탭 줄 오른쪽 문서 동작의 bounds·비겹침을 함께 검사한다.

`open-files`는 시작 화면 → 폴더 → Sidebar 파일 선택, 최근 폴더와 명시적 sample, 미저장 상태의 Open에 확인창 없이 기존 세션 보존, 탭 닫기 미저장 확인의 Save 성공 후 탭 닫기·Save 실패/충돌 보존·Don't save의 쓰기 없는 탭 닫기·Cancel/Escape와 focus 복귀·draft 손실 안내, Save 진행 중 전환 거부를 검증한다. `new-document`와 `folder-navigation`은 폴더 `+`에서 미저장 확인 없이 New 폼을 열고 기존 세션을 보존하는 흐름을 검증한다. 상세 보호 규칙은 [편집 세션 계약](../design/editing-session-save-v1.md#switching-and-recovery)을 따른다. `source-view-pending`은 Source 처리 중 Sidebar의 다른 파일을 선택해도 현재 문서가 유지됨을 확인한다. `open-files --screenshots`는 시작 화면과 폴더 메뉴, 1440/640px 탭 닫기 미저장 확인창(draft 유무)의 수동 검토용 캡처를 `tmp/` 아래 저장한다.

`folder-memory`는 root 섹션의 접힘·펼침 기억, 현재 문서의 Reload, Close 후 다시 열기, 지연된 복원 중 접힘 변경과 최근 폴더 Open 경합을 검증한다(#425, #370). `folder-memory-restoration`은 열린 경로의 복원과 Open·Close 경합, 오래된 기억의 정리, 두 탭의 마지막 동작과 reveal 기억, 중첩 root의 새 문서·폴더 목적지를 검사한다. 하위 펼침과 listing은 저장하지 않는다.

`document-tabs`는 탭별 편집·Undo·Save/Reload, 문서가 삭제된 뒤 활성화와 너비·키보드 동작을 검사한다. `document-tab-memory`는 Reload의 순서·활성 탭과 복구 기록을 검증한다. `settings-modal`은 작업 막대·명령 찾기 진입, 열고 닫을 때 탭 불변과 초점 복귀, 분류로 바로 열기, 하위 확인의 Escape 경계와 640px 배치를 검증한다. `--screenshots`는 한국어 기준 화면을 `tmp/settings-modal-2410/`에 저장한다. `document-tab-startup`은 명시 경로와 기본 문서의 우선순위, 일부만 복원되었을 때의 기억, 지연된 문서 열기와 취소·시간 제한, 저장소가 차단된 경우의 탐색을 검증한다.

`editor-shell`은 인라인 문서 설정의 키보드 진입·접기·포커스 복귀와 편집기/selection/history/draft 보존, 작업 막대의 화살표 이동·탐색기 접기/펼치기·Tooltip, File actions → Reload 취소를 검증한다. `folder-navigation`은 설정 열기와 접기 전후 트리 펼침·스크롤·키보드 위치를, `outline`은 문서 설정의 제목 번호 변경·Undo/Redo·실제 Save/Reload를 검증한다. `layout-rules`는 문서 탭 작업의 넓게 보기에서 문서/dirty 상태 불변과 기기별 유지, 최소 지원 폭 640px을 포함한 각 검사 폭에서 인라인 문서 설정의 화면 경계와 포커스 복귀를 확인한다. 문서 없음·저장 진행·Source에서 문서 설정 진입 제한은 기존 시나리오에서 확인한다. `command-center`는 정확한 명령 이름을 선택해 문서 설정의 양 언어 별칭·펼치기·포커스 이동과 넓게 보기 전환·복원·문서 상태 불변을, `bibliography-connection`은 기존 연결·Save/Reload와 원래 설정 진입점으로의 포커스 복귀를 검증한다. `quiet-document --screenshots`는 기존 동일 상태 비교와 문서 설정을 함께 촬영한다.
`activity-bar`는 합성 플러그인 화면 12개로 낮은 창에서 넘친 항목이 '더 보기'로 모이는지, 숨은 항목이 보이지도 키보드로 닿지도 않는지, 목록의 검색·Enter 실행·현재 화면 표시·Escape 복귀와 막대와 화면 탭의 글자색 한 가지 아이콘(투명한 부분이 없는 그림은 이름 아이콘)을 검사한다. 탐색기 토글·키보드 순서·overlay 위치는 `editor-shell`·`layout-rules`·`folder-navigation`이 맡는다.

`panel-motion`은 움직임을 켠 채 좌우 패널을 여닫는 유일한 시나리오다(다른 셸 시나리오는 움직임 줄이기로 돈다). 애니메이션 시계를 직접 정해 시작·중간·끝의 위치를 재므로 기다리는 시간에 기대지 않는다. 패널과 문서가 함께 밀리는지, 도중에 되돌리기, 닫히는 패널의 초점·클릭 제외, 입력·선택·초안 보존, 두 그룹과 좁은 창, 움직이지 않아야 하는 변화(시작, 내용 바꾸기, 창 크기, 전체 화면, 폭 조절, 움직임 줄이기)를 검사한다. 프레임이 끊기는지는 검사하지 않는다.

`visual-states`는 연 파일 행의 `aria-current="page"`를 기다린 뒤 파일·Outline의 현재 표식과 hover·keyboard focus·geometry를 측정한다. 파일 GET이 진행 중일 때 이전 문서의 Outline 표식은 남아 있을 수 있으므로 새 파일의 준비 신호가 아니다. 현재 상태를 기다린 뒤에도 비색상 표식의 실제 CSS와 너비를 별도로 검사한다.

`ui-language`는 한국어·영어 전환 시 같은 편집기·탭·selection·미저장 내용·속성 초안 보존, Undo/Redo, 표시 중인 오류의 언어 전환, 한국어 UI에서 실제 Save → Reload 및 페이지 재실행 후 언어 설정 유지를 검사한다. `pnpm browser:test ui-language --screenshots`는 동일한 Settings의 영어/한국어 및 640px 한국어 화면을 `tmp/256/`에 저장한다. 기존 영어 시나리오는 재사용 profile의 브라우저 locale을 `en-US`로 고정하며, 언어 시나리오는 종료 시 영어 preference를 복원한다. 초기 언어 정책·저장 실패·번역 키/매개변수·복수형·양 언어 명령 검색은 Editor 테스트에서 검증한다.

`pnpm browser:test admonition-authoring`은 알림 상자 열 종류의 이름표와 원문 바이트 보존, 슬래시 검색으로 다섯 종류 삽입, 블록 메뉴에서 현재 값의 표시와 키보드 변경을 검사한다. `--screenshots`는 1440px 밝은·어두운 테마의 메뉴와 본문을 `tmp/1743/`에 저장한다. [검토용 캡처](../reviews/assets/1743-callout-kinds/light-visible-kinds.webp)는 문서 영역을 담는다.

The `cross-reference` record-removal wait and #407 observation are retained in [Cross-reference regression history](../reviews/verification-history-2026-11.md#cross-reference-regression-history-407).

#409에서 clean 전환은 동기식 세션·세대 표식을 남기고, 복구 목록 읽기가 500ms 기록 턴보다 먼저여도 그 세대의 오래된 기록을 정리한다. 위 `cross-reference`의 제거 대기는 실제 IndexedDB 기록 부재를 확인하는 가치가 있어 유지한다. 즉시 Reload의 제품 회귀는 `document-tab-memory`가 **같은 browser turn의 Undo → Reload**로 검사하며, 그 사이 삭제 대기·Save를 넣지 않는다. 브라우저 탭 닫기 뒤 재열기에서도 제안이 없어야 하고, 일부 편집만 Undo해 실제 미저장 내용이 남으면 제안과 기록이 유지되어야 한다. `recovery-storage`는 clean 표식 후 disposal, 다른 세션과 기존 v1 기록 보존, IndexedDB가 밀린 사이 새 입력이 온 경우의 live snapshot 보존, 표식 접근 실패 시 기존 기록과 경고를 검사한다. 또한 더 최신 dirty 기록을 커밋한 뒤 이전 clean 표식만 되살려, 두 저장소의 비원자적 crash flush가 새 작업을 지우지 않는지 검사한다. 기존 `recovery`의 다른 창 Save/외부 revision 충돌 검사는 그대로 유지한다.

`footnotes`는 본문 중간에 정의를 쓴 파일을 열어도 디스크·dirty 상태가 바뀌지 않고 안내가 표시되는지, Source와 첫 Save·반복 Save·Reload가 같은 정규화 결과(본문 뒤 첫 참조 순서)를 쓰는지, 단일 미주 구역과 번호, 실제 사용한 참조로 복귀, 미주 핸들(드래그·삽입 없음)과 본문 드롭, 참조 순서 변경의 Undo/Redo, Section 삭제·이동, 원문 초안 보존, Enter/Undo와 Source 복사를 검증한다. `footnotes --screenshots`는 1440/768/640px의 수동 비교용 캡처를 `tmp/visual-refinement/footnotes-*.png`에 저장한다. 저장 문법은 MyST footnote를 유지한다.

거부된 Save의 미저장 편집도 복구 대상이다. `footnotes`는 참조 삭제로 저장할 수 없는 실제 snapshot이 기록된 것을 확인한 뒤, 다음 fixture로 넘어가기 전에 **Discard and reload**로 명시적으로 버린다. 저장된 참조 복원·원본 불변·복구 기록 제거를 확인하고 페이지 Reload를 진행한다(#417). Undo 직후 기록 제거 전 Reload의 제품 문제(#409)는 이 시나리오에서 다루지 않는다.

`citations`는 세 명시적 role과 bibliography 선언이 있는 문서에서 실제 타이핑·인용 잘라내기/붙여넣기·Undo/Redo·번호 갱신·Save/Reload·반복 Save와 한국어/영어 상태 표시를 검증한다. `.bib` 요청이 없는지도 확인한다. 의미·경로 거부 규칙은 Core 테스트가 담당한다. `citations --screenshots`는 1440/640px 수동 검토 자료를 추가하며, 현재 계약과 대표 캡처는 [Citations](../design/citations-v1.md)에 있다. `citation-authoring`은 공통 폴더에서 연 문서에서 슬래시 검색 삽입, 인용 폼의 role·키 그룹·잘못된 키 거부·목록에 없는 키, Escape 취소·Apply·Remove, Undo/Redo, Save → Reload와 `.bib` 바이트 불변을 검증한다.

`desktop-updates`는 mock bridge와 실제 Editor 상태로 Settings, 제목 줄의 [업데이트](준비됨·받지 못함·거절 알림·탭 전체 화면·640px 폭), 미저장·초안 탭의 저장 확인 창, 진행 중인 Save/Source/asset의 restart refusal을 검증한다. 키보드로 Settings를 열면 선택된 분류의 실제 포커스를 기다린다. 대화상자 표시만으로 Base UI의 비동기 초기 포커스 완료를 가정하지 않으며, 검사에서 포커스를 강제로 이동하지 않는다. 포커스가 오지 않으면 5초 안에 실패한다(#342). `--screenshots`로 UI 비교를 저장할 수 있다. 업데이트 버전/feed/checksum은 Desktop의 real `NsisUpdater` + mock GitHub integration에서 검증하며 동일 의미 사례를 브라우저에 반복하지 않는다.

`save-before-update`는 mock bridge와 실제 Editor 상태로 [업데이트 전 저장](../design/desktop-distribution-v1.md#save-before-updating-770)의 탭 순서 저장, 첫 실패에서 중단과 다시 시도, 여기서 저장할 수 없는 탭과 다른 창의 탭 안내, 비서가 작업 중일 때의 확인(다른 창에서 새로 시작한 대화 포함)과 두 확인의 순서, 설정 위에 열리는 플러그인 화면의 저장 위치 선택을 검증한다. `--screenshots`는 1440px 한국어 확인·저장 불가·실패 화면을 `tmp/save-before-update-770/`에 저장한다.

## 편집 세션과 저장 검증

- `pnpm browser:test save-session save-error`로 저장·다시 열기, 외부 변경 충돌, 저장 거부 뒤 미저장 편집 보존을 확인한다.
- `pnpm --filter @litzio/editor exec tsx --test test/editor.test.ts test/http-host.test.ts`로 저장 응답의 revision과 충돌 시 원본 보존을 확인한다.
- `pnpm --filter @litzio/cli exec tsx --test --test-name-pattern="preflight conflict" test/cli.test.ts`로 실제 쓰기와 dry run이 같은 충돌을 보고하고 외부 변경 바이트를 보존하는지 확인한다.
- [Production HTTP regression](#production-http-regression)의 CLI 빌드와 `http-host` 시나리오로 실제 파일의 Save → Reload와 revision 충돌을 확인한다.

## Production HTTP regression

로컬에서는 관련 HTTP boundary tests와 아래 HTTP browser 시나리오를 실행한다. CLI 패키징·배포 경계를 바꿀 때 `package`·`test:packaged`도 로컬 실행하며, 그 외에는 필수 Windows/Linux HTTP CI에 맡긴다.

```bash
pnpm --filter @litzio/cli build
pnpm browser:test http-host
pnpm browser:test plugin-screen-code plugin-screen-lifecycle
# CLI 패키징·배포 경계 변경 시 추가 실행
pnpm --filter @litzio/cli package
pnpm --filter @litzio/cli test:packaged
```

The archive test installs outside the checkout with no runtime dependencies and runs Node-only CLI/daemon run, real writes, port conflict and shutdown. The separate HTTP browser scenario starts the built Host with two scratch roots and verifies real Save/Reload, New file/folder, images, dirty/draft guards, revision conflict and SVG script blocking. Do not combine it with Vite scenarios. Windows uses the existing persistent browser profile. `pnpm browser:test http-host --screenshots` saves optional wide/narrow/saved-document manual captures under `tmp/http-host-capture/`. CI runs without this option and uploads only browser failure diagnostics from `tmp/browser-results/`; all DOM and Save/Reload assertions remain enabled.

Windows HTTP는 [CI의 HTTP 시나리오 목록](../../.github/workflows/ci.yml)에 따라 host와 plugins 두 독립 runner에서 실행한다. 두 그룹 모두 package와 crash recovery를 실행하며 `test:packaged`는 host에서만 실행한다. runner별 checkout·fixture·daemon·포트를 공유하지 않는다. Linux는 동일 runner에서 전체 묶음을 실행한다.

HTTP boundary tests are included in `pnpm test`; targeted command: `pnpm --filter @litzio/editor exec tsx --test test/http-host.test.ts`. Each selected OS runs the archive test once and all HTTP browser scenarios. Windows unit/integration coverage, including `file-identity.test.ts`, belongs to the two Desktop unit partitions (together `pnpm test`); PRs select Desktop packaging whenever HTTP is selected. PR path selection and full checks on main pushes follow the [Verification matrix](../../CONTRIBUTING.md#verification-matrix), with [ci-execution-policy.mjs](../../scripts/ci-execution-policy.mjs) as the path-rule source of truth. See [HTTP contract](../design/http-host-v1.md) for scope and deployment limitations.

## Windows Desktop regression

Windows Desktop 패키지·자산 검증·packaged 회귀·제거는 PR에서, Windows 단위 시험 두 묶음은 큐에서 경로에 따라 실행한다. [Verification matrix](../../CONTRIBUTING.md#verification-matrix)에 따라 전체 main fallback은 양쪽을 실행한다. 모든 릴리스 모드에서 공개 Stable 0.0.5 기반 갱신과 같은 소스의 Stable·Beta 갱신, 전체 제거의 성공을 요구한다.

공개 0.0.5 Stable fixture는 `GH_TOKEN`이 있으면 GitHub Releases asset API에 인증하여 다운로드하고, 토큰이 없으면 공개 URL을 사용한다. 두 경로 모두 기존 크기·SHA-256·업데이트 SHA-512 검증과 HTTP 504 재시도 횟수를 유지한다. 인증 여부와 요청 URL은 Actions 로그에 남기며 토큰은 출력하지 않는다. 다운로드 캐시의 실제 경로·키·main 저장 정책은 [Verification matrix](../../CONTRIBUTING.md#verification-matrix)를 따른다.

Packaged 테스트의 모든 직접 실행은 `--lang=en-US`로 Chromium UI 언어를 고정하여 OS 언어와 무관하게 영어 UI를 검증한다(#449). 이 인자는 `.md`가 아니므로 Desktop의 문서 인자 처리에서 무시된다. 업데이트 테스트는 설치기가 인자 없이 재실행해도 영어를 유지하도록 테스트 소유 profile의 `litzio.uiLanguage`도 `en`으로 저장한다. 당시 공개 설치본 `0.0.1-beta.4`는 영어 전용이었다. 업데이트 테스트의 상태 확인은 이 버전의 `Ready`와 현재 `ready`를 모두 인식한다.

Windows x64에서 아래 명령 중 변경 영역의 tests/typecheck·browser 회귀를 선택한다. 패키지된 Desktop 검사 명령의 실행 기준은 [Verification matrix](../../CONTRIBUTING.md#verification-matrix)를 따른다. `package`와 아래 tests는 공개 Release를 만들지 않는다.

```bash
pnpm --filter @litzio/desktop test
pnpm --filter @litzio/desktop typecheck
pnpm --filter @litzio/desktop test:update
pnpm --filter @litzio/desktop package
pnpm --filter @litzio/desktop exec tsx scripts/verify-release.ts --tag v0.0.7-beta.1
pnpm --filter @litzio/desktop test:packaged
pnpm browser:test desktop-updates
```

`test:update`는 기존 Litzio 설치/user data/updater cache가 있으면 거부한다. 테스트 전용 NSIS 두 버전을 로컬 feed로 설치·업데이트하고, 미저장 문서의 저장 확인 창 취소, **Save all and update**로 저장 후 설치/재실행과 문서 보존, uninstall을 검증한다. 실패 시에도 자신이 설치한 프로세스와 data를 정리한다. 사용자 설치를 지워서 실행하지 않는다. 생성 경로는 `tmp/desktop-update/`와 앱의 기존 generated build/release 폴더다. 테스트 후 normal `package`를 실행해야 테스트 버전/HTTP feed가 산출물에 남지 않는다.

`pnpm --filter @litzio/desktop test:uninstall`은 일회용 Windows CI에서만 실행한다(`CI=true` guard).
clean package를 실제 설치하고 손상된 CLI owner, 외부 파일, helper 누락, 환경 접근 실패를 각각
interactive/silent 제거에 주입한다. 앱·제거 등록 삭제, 불확실한 파일 보존, 실제 PATH 결과와 경고
진단을 확인한다. 4,000자 이상의 한글·따옴표·`%VAR%` PATH 및 stale snapshot 거부도 실제 레지스트리에서
검사한 뒤 원래 PATH로 돌린다. 탐색기 폴더 메뉴(#2789)는 등록 값, 등록된 명령의 실제 실행, 다시 설치할 때의
재등록, 제거 뒤 자기 키만 삭제를 확인한다. native dialog driver는 테스트가 시작한 uninstaller PID의 OK만 누른다.
진단은 `tmp/desktop-uninstall/`에 수집한다.

기본 설치·업데이트 검증은 Stable `0.0.1 → 0.0.2`다. Beta 릴리즈 회귀에서는 아래 PowerShell 명령으로 `0.1.0-beta.1 → 0.1.0-beta.2`도 검증한다. Beta feed에는 Stable Release가 없으며 최초 기본 채널, `beta.yml` 검색과 Beta 설치/재실행, 저장된 preferences·채널·사용자 데이터·Markdown 보존을 확인한다. 이는 테스트 fixture의 보존 검사이며 beta.1의 모든 문서·복구 기록·설정에 대한 하위 호환성 보장은 아니다. 이후 환경 변수를 제거하고 normal `package`를 실행한다.

```powershell
$env:LITZIO_TEST_UPDATE_CHANNEL = 'beta'
try { pnpm --filter @litzio/desktop test:update }
finally { Remove-Item Env:LITZIO_TEST_UPDATE_CHANNEL }
```

`test:packaged`는 production app의 문서 없는 시작과 선택한 sample, 외부 .md, Save→재실행, Figure, 합성 image paste/asset, folder/New, 폴더 인자로 첫 실행·두 번째 실행(#2789), 비서에 끌어 놓은 파일의 경로(#2788), conflict, 종료 보호, channel 유지와 직접 실행의 시작 시간/working set/TCP listener를 검증한다. app별 고정 profile은 `tmp/desktop-e2e/profiles/`에 재사용하며 Electron 자동화는 설치형 Chrome profile을 사용하지 않는다. 직접 실행한 PID만 종료한다. OS 실제 clipboard/IME, SmartScreen 및 서명된 실제 GitHub delivery는 이 테스트의 판정 대상이 아니다.

직접 실행 계측은 실제 `ChildProcess`가 계측 전후 살아 있는지와 root PID의 실행 파일을 확인하고, 고정된 프로세스 목록에서 생성 순서가 맞는 부모 PID를 따라 자식 트리를 만든다(#491). 처음 관측한 자식의 부모 PID가 더 젊은 앱 소유 프로세스로 재사용되었다면, root보다 오래된 자식은 제외한다. root와 같거나 이후에 생성된 자식은 실행 파일이 앱 디렉터리 안에 있으면 포함하고, 외부 경로·경로 불명이면 PID·생성 시각·부모 PID가 포함된 `Ambiguous ownership` 오류로 계측을 실패시킨다. CI에서도 이 조건을 만나면 같은 오류가 발생하며 묵시적으로 제외하지 않는다. 이미 앱 소유로 확인한 자식은 PID와 생성 시각이 모두 같으면 부모 종료·부모 PID 재사용 뒤에도 소유로 유지한다. 초기·최종 계측과 각 계측의 전후 목록 사이에 이 정보를 전달하며, 두 계측 모두 Desktop이 시작한 고정 loopback daemon listener 하나를 확인한다(ADR-0016 PR3). 비동기 수집 중에도 Node가 원래 process handle의 종료를 관측하며, 서로 다른 시계의 launch 시각을 비교하지 않는다. TCP 조회 뒤에도 root와 해당 listener의 PID·정밀 생성 시각을 대조하며 종료·PID 재사용·계측 오류는 실패한다. 로그에는 소유 프로세스의 PID·부모 PID·생성 시각·실행 파일을 남긴다. 재현 가능한 PID 재사용·orphan listener·모호성 거부 회귀와 Windows collector 검사는 Desktop unit tests에 포함된다. 프로세스/TCP/프로세스 조회는 원자적이지 않고 관측 전 사라진 ancestry 전체를 복원하지 못하며, updater/installer 종료 후 잔류 프로세스 전체를 검증하는 assertion은 없다.

수동 release workflow는 기존 tag를 검증하고 최종 artifact를 검증/업로드한다. 서명/승인 절차는 [Contributing](../../CONTRIBUTING.md#windows-desktop-builds-and-releases), 현재 계약과 검증 결과는 [Desktop distribution](../design/desktop-distribution-v1.md)에 있다.

## Real GitHub Beta update

Desktop 소스 `0.0.7-beta.1`은 [게시 대기](../releases/v0.0.7-beta.1.md) 중이다. 최신 공개 Stable/Latest는 [`0.0.6`](../releases/v0.0.6.md), 직전 Stable은 [`0.0.5`](../releases/v0.0.5.md), 최신 공개 Beta는 [`0.0.6-beta.11`](../releases/v0.0.6-beta.11.md)이다. 후보 공개 후 opt-in 검사는 공개 Stable `0.0.6`에서 Beta 채널을 선택해 `0.0.7-beta.1`로 업데이트한다. 실제 GitHub 설치·업데이트는 **미실행·미검증**이다. IeumDoc beta.4는 Litzio로 자동 업데이트되지 않으며 새 설치가 필요하고 데이터·설정·복구 기록은 이전되지 않는다.

CI local-feed의 같은 소스 fixture는 Stable `0.0.1 → 0.0.2`, Beta `0.1.0-beta.1 → 0.1.0-beta.2`이다. 릴리스 전 공개 설치본 회귀에서는 공개 `0.0.5` Stable을 설치하고 설정의 릴리스 채널에서 Beta를 선택한다. 선택이 반영되면 로컬에서 빌드한 Beta 후보 `0.0.7-beta.1`로 업데이트해 Beta daemon·`beta.yml`, NSIS 설치와 시작, 저장한 채널과 사용자 데이터 보존을 검증한다.

이 opt-in 검증은 두 버전의 공개 후 명시적 승인 범위에서 실행한다. 모의 Feed 성공은 이 검증의 성공이 아니다. 이미 설치된 Litzio나 사용자 데이터·cache를 삭제해서 실행하지 않는다. 별도 Windows 테스트 계정/VM을 권장한다. 테스트는 기존 설치, `%APPDATA%\litzio`, `%LOCALAPPDATA%\litzio-updater`, 기본 설치 폴더가 하나라도 있으면 거부한다. 이 검사 후에만 테스트가 소유하는 per-user 설치와 profile/cache를 만들고 정리한다. Markdown은 `tmp/desktop-update/documents/`에만 만든다.

```powershell
pnpm --filter @litzio/desktop test:update:github
```

이 opt-in 경로는 두 버전이 공개됐는지 확인하고 출발본의 `latest.yml`과 목표본의 `beta.yml`을 검증한다. 이어서 공식 `0.0.6` 설치 파일을 HTTPS로 받아 GitHub SHA-256·메타데이터 SHA-512·크기를 대조한다. 설치본의 기본 채널이 Stable인지 확인하고 설정에서 Beta를 선택한다. 이어 실제 GitHub Provider가 제공하는 버전이 `0.0.7-beta.1`인지, 자동 다운로드와 검증, 일반 종료 시 설치 보류, IPC 실패 시 재시작 거부, 미저장 문서의 저장 확인 창 취소를 검사한다. **Save all and update**로 저장한 뒤 설치·재실행하여 PE FileVersion, 실행 로그, 채널과 환경설정, 사용자 데이터와 Markdown 보존을 확인한다. 더 최신 버전이 제공되면 다른 버전을 설치하지 않고 실패한다. Release/tag/asset 변경 API는 호출하지 않는다.

공개 버전 안내는 실제 게시 결과를 확인한 뒤 갱신한다. 서명 인증·SmartScreen reputation 검증은 이 unsigned 경로의 판정 범위가 아니다.

`pnpm browser:test ui-prose-wrap` checks the 640px Dark/Korean tab-row draft explanation, embedded statuses/helpers and table metadata forms using actual computed `word-break` and Korean word rectangles. It also checks that document prose/table cells and literal code/control boundaries retain their wrapping. `--screenshots` writes `tmp/ui-wrap-833/after-640-draft-form.png`.

## Manual review

- [TEST_GUIDE](TEST_GUIDE.md): 실행 옵션, CI, OS IME·실제 앱 clipboard 등 자동화가 판정하지 않는 시나리오.
- [Visual change review](#reviewing-a-visual-change): 같은 상태의 Before/After 캡처와 검토 절차.
- [Layout Rules](../design/editor-layout-rules-v1.md): 정렬·간격·control 치수 기준.
- 다른 PC의 문제는 `daemon.log`·`desktop.log`로 daemon 시작·종료와 이유, 실패·느린 요청, 이벤트 루프 멈춤, Desktop의 연결 끊김·다시 연결(같은/새 instance)을 확인한다([기록 항목](../design/http-host-v1.md#daemon-log-1915)).

### Reviewing a visual change

A change to the Editor's look or a new visible control states which [Visual Language](../design/editor-visual-language-v1.md), [Layout Rules](../design/editor-layout-rules-v1.md) or [UI pattern](../design/ui-patterns-v1.md) rule it follows, or updates the relevant contract in the same PR. Compare the same states before and after:

1. Capture the clean base before editing and preserve its files separately, or check out the base in a second worktree and start its dev server on a free port (for example 5174).
2. In each checkout, run `pnpm browser:test quiet-document --screenshots` against that checkout's own server; in the base worktree set `LITZIO_BROWSER_URL=http://127.0.0.1:5174`. Fixtures and captures belong to the checkout that runs the command.
3. Compare the captures in each checkout's `tmp/visual-refinement/` and attach the representative pairs to the PR.

Litzio keeps one stylesheet; comparison captures do not need a runtime old/new theme toggle. Record the actual HEAD, viewport, DPR/zoom, scroll/interaction state and font environment. CSS studies and mockups are not product Before images.

Use 1440px as the default comparison width under [ADR-0010](../adr/0010-supported-viewport-and-input.md) and owner decision #1455; add 640px captures when layout changes there. At the minimum width, check for unintended overlap, clipping and unreachable controls; side-by-side multi-panel screens guarantee basic operation and wider-window guidance. Keep existing automated 640px assertions. Follow the [Windows browser/session rules](../contributing/windows-browser-automation.md), and close processes started for the comparison. Captures are manual evidence, not screenshot assertions or owner visual approval.

목록·그림의 내용이 완성된 상태를 기다린 뒤 촬영한다. 공개할 캡처는 기존 Playwright `mask` 관례를 재사용한다. `.document-path`, `.sidebar-folder-name`, `.document-start-folder-path`, `.command-center-result-detail` 등 파일 경로·최근 폴더 영역을 가리고, 설정·진단·선택 창에서 추가로 드러나는 로컬 값도 해당 영역을 가린다. 촬영 코드를 실행했다는 사실만으로 가림을 판정하지 않으며, 게시 전에 모든 이미지를 한 장씩 열어 계정·PC 이름·실제 경로가 없는지 확인한다. 합성 fixture 이름과 실제 로컬 값을 구분하고, 가림의 색은 해당 표면 토큰을 사용한다.

## Native document boundary

Success fixtures cover supported Markdown with and without frontmatter, including preservation of the existing `litzio` field. Core owns native admission. CLI tests cover exclusive create, failed text/JSON check and unchanged bytes. Host tests cover refused files and Save revalidation. `pnpm browser:test writeability-preflight` opens actual unsupported Markdown in a text tab with Read as the initial view. It also checks the modal Alert and focus return with an intercepted `native-*` HTTP failure, the top error for a permission failure, and preservation of the current document, selection, unsaved content and property drafts. `new-document`, `source-view`, `outline` and `property-drafts` retain their interface checks. Production HTTP and packaged Desktop use the same Core admission.

## Local recovery regression

`pnpm browser:test recovery-reload` checks that a rejected quick save remains recoverable after a lost status request, Reload and Save, including a refusal to move the parent folder to Trash. Run `pnpm browser:test recovery-reload --screenshots` for the recovery notification and refusal in both themes at 1440 and 1920 pixels.

`pnpm browser:test recovery-storage recovery recovery-structure` checks actual IndexedDB ordering/deletion barriers and the user recovery flow with real Vite files. `recovery-structure` adds New/title/Enter, Equation/Table/Figure content and captions, dirty Restore → Save → Reload, readable fallback and live Korean/English refusal reasons. `pnpm browser:test recovery --screenshots` combines those UI assertions with 1440/640px captures of empty/list/prompt/settings/clear/failure/incompatible states in `tmp/296/`; `pnpm browser:test recovery-structure --screenshots` captures the structured recovery/fallback in `tmp/331-*.png`. The snapshot initialization/Save replay semantics remain covered by `document-session` and Editor tests; they are not repeated as a Host semantic matrix.

To verify recovery across production HTTP browser and packaged Desktop process restarts ([#296](https://github.com/litzio/litzio/issues/296)), run after the builds described above:

```bash
pnpm browser:test http-host
pnpm --filter @litzio/desktop test:packaged
```

The HTTP command includes `http-recovery.spec.ts`: actual browser process termination and a new
PID using the same persistent checkout profile and origin, while the production server stays
running. New title/Enter, Equation/Table/Figure and caption content are recorded before the first crash.
Two crashes cover Restore → Save/Reload and external disk modification before Restore
→ Save 409 without overwrite. Use the runner-owned local Host for this scratch-file test; do not
point it at a remote/user server. Windows uses Chrome; Linux uses Playwright Chromium in CI.

Both HTTP crash restarts explicitly request `?path=…` and expect that file's recovery review
dialog under the [startup precedence contract](../design/editing-session-save-v1.md#tab-navigation-memory-383).
The durability assertion concerns the committed IndexedDB record, not navigation preferences:
after a forced process kill, older clean-tab memory can return and hide the start-screen list (#417).

Desktop's cohesive recovery test kills only its owned packaged app tree, restarts at
the fixed daemon HTTP origin with the same `userData`/`sessionData`, restores applied text and a pending Figure,
and verifies real Save/Reload. A subsequent normal `BrowserWindow.close()` exercises the native
close guard, with the existing dialog-answer seam choosing **Close without saving**, then verifies
retained work and external conflict after restart. This is actual app lifecycle/storage/Host
execution with a stubbed native dialog answer, not an OS dialog-click test. Each test's initial
launch clears only its own recovery DB; subsequent launches in that test preserve it. Profiles
are retained across suite runs. This also prevents previous close tests' records from intercepting
the next run with a recovery prompt.

Both flows inspect the expected committed record before terminating; a 500ms sleep would not
establish recording. Only the last successful record is protected. Later input, OS/power loss,
profile removal and another origin/device are outside that proof. The 500ms interval is scheduling, not a recording deadline.

Past local execution, required CI and proof artifacts: [Host recovery execution history](../reviews/verification-history-2026-11.md#host-recovery-execution-history-296-pr3).

## 비서 자동 검증

- `pnpm --filter @litzio/editor exec tsx --test test/assistant-host.test.ts test/provider-connections.test.ts test/http-host.test.ts`로 공유 HTTP/CLI 설정, 사용 불가 공급자 거부, 대화 보존, Host별 CLI 호출 고정과 공급자 종료를 확인한다. 공급자 대역을 사용한다.
- `pnpm browser:test assistant assistant-settings assistant-history assistant-result assistant-question`으로 설정·대화·답변 파일 링크의 기본 열기, 문서 변경의 되돌리기와 질문 응답·이력 보존을 확인한다. `assistant`는 주기 확인을 막은 상태에서도 턴이 끝나면 열린 문서의 revision을 즉시 요청하는지 검사한다.
- Copilot CLI가 설치된 환경에서 `pnpm exec tsx --test scripts/assistant-acceptance/ollama-view.ts`로 도구 이미지 전달을 검사한다. 가짜 Ollama가 파일 보기를 요청하고 다음 모델 요청에서 원본 PNG 바이트를 비교한다. 실행 파일을 지정하려면 `LITZIO_TEST_COPILOT_BIN`을 사용한다.
- `pnpm browser:test assistant-ollama`로 비서 설정의 공급자 세 줄, Ollama 진단의 정상·세 가지 사용 불가 이유·주소 변경, 입력창의 공급자 선택을 합성 Host 응답으로 확인한다. Ollama의 두 연결 분리·기록한 모델로 재개·CLI 업데이트 뒤 연결별 다시 띄우기는 위 단위 검사의 가짜 Copilot과 가짜 Ollama로 확인한다.
- `pnpm browser:test assistant-cli-update`로 공급자 목록의 버전 줄과 [업데이트](늦은 버전 확인·진행·실패·성공), 진단의 CLI 새 버전 상태와 업데이트 진행·성공·실패·업데이트할 수 없음 표시, 쓸 수 있는 CLI가 없을 때(설치가 손상됨·정책으로 차단됨·응답 지연)의 진단 CLI 줄과 공급자 준비 안내, 설치·로그인·터미널 로그인 뒤의 확인 중 표시와 자동 갱신, Copilot CLI 첫 실행의 준비 중 안내, 첫 실행이 제한을 다 쓴 로그인·대화 복원 뒤 스스로 다시 확인하지 않는지를 합성 Host 응답으로 확인한다. `--screenshots`는 공급자 목록의 버전 상태를 `tmp/3015/`에, 세 상태를 `tmp/2725/`에, 확인 중과 응답 지연을 `tmp/2763/`에, 첫 실행 준비 중과 복원의 응답 지연을 `tmp/2938/`에 저장한다. 실제 `codex update`·`copilot update`는 CI에서 실행하지 않는다. Host 쪽 실행·시간 제한·동시 실행 거절·진행 중인 턴 보존과 CLI는 위 단위 검사의 가짜 실행 파일로 확인한다.
- 실제 모델은 [비서 수락 시험](#비서-수락-시험-수동-측정)을 따른다.

Run `pnpm browser:test assistant --screenshots`, `pnpm browser:test assistant-settings --screenshots`, and `pnpm browser:test assistant-history --screenshots` separately for manual screenshots.

#1443 / #1530 / #1810: Provider/Host tests own protocol, index persistence and explicit-Host CLI
`assistant conversation` / `assistant answer` / `assistant rename` / `assistant archive`. Manual 1440/640px Light/Dark captures
are separate from CI. The [historical real-call proof](../design/assets/assistant-question-1443/real-proof.json) retains the earlier acceptance evidence; current panel captures are linked from [UI patterns](../design/ui-patterns-v1.md#비서-패널-시각-확인-1686).

## 비서 수락 시험 (수동 측정)

실제 AI 호출을 쓰므로 CI에서 실행하지 않는다. 자동 판정이 아닌 수동 점검이며,
파일·값·`litzio check` predicate는 완수 여부를 검토하는 근거다. 문장 품질·화면 렌더링은 판정하지 않는다.

실행기는 간이 점검(`--smoke`)에 Codex `gpt-6-luna` low를, 일상 점검(`--smoke` 생략)에 `gpt-6.1-terra` high를 쓴다.
핵심 업무 수락은 [저장소 검증 기준](../../AGENTS.md#verification)에 따라 `gpt-6.2-sol` medium으로 별도 확인한다.
실행기에는 Sol을 선택하는 옵션이 없으므로 간이·일상 점검 결과만으로 핵심 업무 수락을 판정할 수 없다.

```bash
pnpm install --frozen-lockfile
pnpm --filter @litzio/cli build # CLI와 production Editor/HTTP Host 함께 빌드
pnpm exec tsx scripts/assistant-acceptance/run.mjs --smoke # 간이 점검, 1회
pnpm exec tsx scripts/assistant-acceptance/run.mjs --opened-only # 즐겨찾기 폴더만, 13회
pnpm exec tsx scripts/assistant-acceptance/run.mjs         # 일상 점검, 13과제와 권한 실패 비교
```

실행기는 빌드된 `packages/cli/dist/cli.mjs daemon run`으로 Host를 시작한다. 기존 빌드 표식이 비서의 `litzio`도 같은 JS CLI로 선택하며 소스 변환 캐시는 사용하지 않는다. 빌드가 없거나 빌드 입력보다 오래되면 AI 호출 전에 중단한다. 소스를 바꾼 뒤 위 빌드를 다시 실행한다. 종료 시 완수·미완수·판정 불가 합계와 과제별 시간·쓰기 방식·승인 요청 수를 콘솔 표로 출력한다.

[과제 데이터](../../scripts/assistant-acceptance/tasks.mjs)와 [실행기](../../scripts/assistant-acceptance/run.mjs)를 분리했다.
실행마다 OS 임시 폴더에 합성 자료·독립 Host 프로필·비서 작업 폴더를 만들고, 기존 HTTP 대화 route로만 전송·조회·중단한다.
기존 Codex 로그인과 CODEX_HOME을 유지한다. 브라우저·설치본·기존 daemon은 사용하지 않는다.
실행기는 `LITZIO_DATA_DIR`, `LITZIO_ASSISTANT_CWD`, `LITZIO_ASSISTANT_SETTINGS_FILE`, `LITZIO_DAEMON_DIR`, `LITZIO_PLUGINS_SETTINGS_FILE`을 모두 실행 전용 임시 폴더 아래로 지정한다.
중단 후 `--continue <results.json>`은 아직 시도하지 않은 과제만 이어서 실행한다.
`--compare <results.json>`은 저장된 파일을 다시 판정하고 아직 비교하지 않은 권한 실패만 전체 접근으로 실행한다.
`--task <id> --opened-only`는 지정 과제만 새 격리 환경에서 1회 실행한다. 전송 오류의 cause 체인과 당시 Host warn/error 로그 끝부분을 결과에 남긴다(로그가 없으면 빈 목록).
전송 오류는 재전송하지 않으며 턴을 확인하지 못한 과제는 판정 불가다.
출력 위치는 콘솔에 표시되며 `results.json`과 `results.md`는 커밋하지 않는다. 임시 폴더도 자동 삭제하지 않는다.
Host·공급자는 finally에서 종료한다. 비정상 강제 종료 시 출력 PID의 자식 프로세스만 확인해 정리한다.

각 과제는 최대 10분 관찰하며 승인 요청에는 답하지 않고 승인 대기로 기록·중단한다.
즐겨찾기 폴더만에서 미완수이고 권한·샌드박스 원인으로 분류된 과제만 새 자료·대화의 전체 접근으로 1회 비교한다.
전체 실행은 최대 26회(즐겨찾기 폴더만 13회와 비교 최대 13회), smoke는 1회다. 반복 실행도 실제 호출 예산에 포함하므로 한 작업에서 총 30턴을 넘기지 않는다.
사용량·모델 용량 오류에서는 측정을 중단한다. 다른 공급자로 바꾸지 않는다.

호출 수는 대화 스냅샷의 고유 tool 항목을 Host·공급자 편집·셸로 센다. 변경 항목 수는 `fileChanges`가 있는 항목 수이며
실제 UI 클릭 성공을 뜻하지 않는다. 셸 명령 목록은 읽기·검사도 포함하므로 문서 쓰기 방식은 명령과 파일 변경을 사람이 대조한다.
실패 원인의 키워드 분류도 잠정값이다. 최종 보고 전에 오류·마지막 답변·부산물과 대조한다.
수식 과제는 원문의 단일 역슬래시와 check를 별도로 확인하며 렌더링 정확성은 보장하지 않는다.
작은 합성 fixture는 XLSX(openpyxl), PPTX(python-pptx), PDF(reportlab)로 만들었다.
이 도구는 CI allowlist에 추가하지 않으며 기존 unknown-path CI 검사를 유지한다.

## 플러그인 실행 검증

- `pnpm --filter @litzio/editor exec tsx --test test/plugins.test.ts test/plugin-operation-errors.test.ts`로 신뢰 확인, reload, crash·timeout과 공개 오류의 비밀값 가림을 확인한다.
- `pnpm browser:test vite-plugins`로 개발 Host에서 플러그인을 켜고 끌 때 화면 진입점이 나타나고 사라지는지 확인한다.
- `pnpm browser:test plugin-settings-tabs`는 설정 목록에 플러그인 바로 가기가 없는지, 명령 센터에서 플러그인을 열면 검색칸에 초점이 놓이는지 확인한다. 사이드바 검색과 키보드 이동, 늦거나 실패한 소개, 공식 배포처의 신뢰·설치와 제거를 확인한다. 확인과 진행 중의 본문 위치, 사이드바 전환 뒤 상세 유지, 우클릭과 키보드 메뉴 실행 뒤 활성 탭, 직접 제거 뒤 오류 알림도 검사한다. 비루프백 HTTP의 제약을 재현하기 위해 이 페이지에서 `crypto.randomUUID`를 숨긴다. 격리 Host의 시험용 카탈로그와 꾸러미를 쓰며 `--screenshots`는 합성 목록과 소개로 한국어 화면을 촬영한다.
- [Production HTTP regression](#production-http-regression)의 CLI 빌드 뒤 [HTTP 시나리오 목록](../../apps/editor/test/browser/scenarios.ts)의 관련 플러그인 검사를 `pnpm browser:test <시나리오>`로 실행한다. CLI와 화면의 상태·설정이 일치하고 비밀값이 응답에 나타나지 않아야 한다. 화면 코드와 저장 검사는 아래를 따른다.
- 배포 경계 변경은 [Production HTTP regression](#production-http-regression)의 아카이브 검사(`packages/cli/test/packaged.test.ts`)를 실행한다. 설치된 CLI가 동봉 SDK로 외부 플러그인을 실행하고 두 Root에서 저장해야 한다. Desktop 설치본의 CLI·플러그인 목록 확인은 CI의 `apps/desktop/test/packaged/cli.e2e.ts`에서 실행한다.

### 플러그인 화면 코드 (#1592)

`pnpm browser:test plugin-screen-code`는 production HTTP에서 blob 화면 렌더·공용 부품·작업 호출·오류 경계와 문서 탭의 생존, 문서 미리보기, 경로 선택을 확인한다.

`pnpm browser:test plugin-screen-lifecycle`은 production HTTP에서 화면의 저장·닫기·창 이동과 파일 관찰, 화면 점검(`check-screen`)을 확인한다. 화면 미저장 확인의 취소와 값·초점 복귀, 버리고 닫기, 표시 해제·reload, 문서와 화면이 섞인 순차 확인, 창 종료 이벤트 보호를 같은 화면 시나리오에서 검사한다. 양방향 창 이동은 미저장 항목의 비활성과 툴팁, 표시 해제 뒤 실제 이동을 확인한다. 파일 revision 검사는 Node에서 파일을 바꿔 `setCurrentFile`을 호출한 화면, 숨긴 파일별 탭, 떼어낸 창이 자기 파일의 관찰값을 받는지 확인한다. 떼어낸 창에서 고른 파일의 탐색기 이름 변경은 주 창 복귀 안내와 함께 거절되어야 하며, 한 경로의 정책 거절이 같은 창의 정상 파일 관찰을 막지 않는지도 검사한다. 자기 저장은 처리 코드 응답과 파일 관찰 순서가 달라도 외부 변경으로 표시되지 않는지 확인한다. 탐색기는 파일 삭제 경고와 취소, 하위 파일이 열린 미저장 화면 때문에 폴더 삭제가 거절될 때의 입력 보존을 확인한다. `--screenshots`는 1440px 한국어 밝은·어두운 테마의 화면 탭과 닫기 확인을 `tmp/screen-unsaved-*.png`에 촬영한다.

플러그인 Host 단위 검사는 활성 코드 전달·로컬 JSX reload·변환 진단·임의 JSON·React 인스턴스 공유·의존성 없는 bundle 실행을 보호한다. 기존 CLI/Windows packaged 외부 SDK 회귀는 포함된 npm/네이티브 esbuild로 로컬 패키지를 설치·묶고, node_modules를 옮긴 뒤 실행하는 계약도 확인한다.

`pnpm browser:test plugin-screen-connection`은 production HTTP와 Desktop 브리지 대역을 사용한다. 인스턴스 검사를 지원하는 daemon에서 연결 확인이 5초 만에 만료돼도 진행 중인 화면 저장이 실제 영수증을 받고, 같은 주소의 다른 인스턴스가 관측되면 이전 화면이 내려가는지 확인한다. 인스턴스 검사를 지원하지 않는 daemon의 응답을 재현한 뒤에는 연결 확인 만료로 화면이 내려가 같은 주소의 교체 Host에 저장이 전송되지 않는지 확인한다. HTTP 경계 검사는 이전 인스턴스의 저장을 본문 처리 전에 거절하고 파일을 만들지 않는지 확인한다.

`pnpm browser:test document-view-editing`은 production HTTP에서 플러그인 화면의 [문서 보기 내용 편집](../design/plugin-screens-v1.md#내용-편집)을 확인한다. 오타 고치기와 표 칸의 인라인 수식이 블록을 벗어날 때 실제 파일에 저장되고, 저장 뒤에도 강조·연결 띠·스크롤·클릭 알림이 이어지며, Enter·Backspace·여러 문단 붙여넣기·블록 입력 규칙은 문서를 바꾸지 않고 안내만 띄운다. 되돌리기의 저장, CDP 조합 이벤트로 넣은 한국어(문단·표 칸, 조합 중 Ctrl+S), 미저장 상태의 reloadKey 변경, 밖에서 바꾼 파일의 충돌과 다시 읽기를 확인한다. 유일한 미주 참조와 표 캡션의 미주 참조 지우기가 거부되고 저장 요청 없이 파일이 그대로인지, `editContent`를 끈 뒤 이전 target이 유지되는지, 블록 없는 문서가 입력을 받지 않는지도 확인한다. 실제 OS 한국어 입력기는 확인하지 않는다. `--screenshots`는 거부 안내·충돌·저장 중 상태를 `tmp/document-view-editing-*.png`에 남기고, 약 2,000블록 합성 문서의 열기(읽기 전용과 비교)·입력 반영·저장 시간을 scenario-result에 남긴다(판정 없음).

실제 비서 측정은 저장소 밖의 합성 CSV·빌드 복사본·격리 Host 프로필로 실행한다. Codex gpt-6.1-terra high·전체 접근, 초기 생성과 기준선 수정의 연속 두 턴 및 hover·확대 과제의 새 대화를 사용한다. 프롬프트에 방법·도구·라이브러리 이름을 넣지 않고 합계 16턴 이내로 제한한다. 각 턴 뒤 실제 브라우저 화면을 확인하며 UI·회사의 registry/프록시·설치본 수락을 별도로 기록한다.

## Packaged CLI Windows timing diagnostics

offline 설치·shim·Node 문서 명령과 실행 Host의 SDK/화면·두 Root 저장 계약을 같은 설치물에서 순차 실행하며 각각 60초를 적용한다. 설치와 Host를 다시 만들거나 검사 실패를 재시도하지 않는다. 정리는 15초 suite hook에서 보장하고 기존 Host 시작·lock 명령·정지의 하위 제한은 유지한다. 성공 queue도 합산 58.949초였고 실패는 77.811초였던 [단계 측정과 예산 분리 근거](../reviews/windows-packed-cli-budget-2026-11.md)를 따른다.

`packages/cli/test/packaged.test.ts`는 오프라인 npm 설치·설치된 shim·Node CLI·Host 기동·외부 플러그인 dependencies/bundle·두 Root 저장·종료·정리의 단계 시간을 JSON으로 출력한다. npm의 idealTree/unpack/install 시간도 출력하며 경로·설정값은 기록하지 않는다. 실제 npm tarball 설치와 shim 및 외부 라이브러리의 offline bundle 보호는 유지한다. 의존성을 테스트 프로젝트에 먼저 선언해 npm의 중복 tarball manifest 해석을 피한다. 로컬 측정에서 `LITZIO_PACKAGED_RETAIN=1`은 검증 자료 폴더만 보존하며 제품 검사를 생략하지 않는다.

이 테스트와 `test/helpers/external-plugin.ts` 변경도 일반 HTTP 경로 규칙을 따른다. PR의 Windows HTTP host·plugins 두 job과 필수 집계는 Linux HTTP와 같은 선택 값을 사용한다.

포함 npm의 압축 배포 후 packaged 검사는 일반 Host 기동에서 npm cache가 생성되지 않고, 외부 라이브러리 설치 시에만 Host 데이터의 cache가 준비됨을 함께 확인한다. 배포물에는 npm 디렉터리 없이 npm.tar.gz가 있어야 한다. 단위 검사는 동시 게시·cache 재사용·부분 archive 실패·이전 staging 잔재 무시·archive 변경을 보호하며 실제 offline npm 설치/bundle 검사를 대체하지 않는다.

### 비서 화면 도구 제거 (#1360)

`provider-connections`와 `assistant-host`는 저장 경로·접수 식별·질문 수명·Copilot 턴별 권한·첨부·문서 변경 보호를 유지하며 삭제한 여섯 도구가 Codex/MCP 목록에 없음을 확인한다. `assistant` 브라우저 시나리오는 활성 경로 직접 전송, 미저장 본문 미전송, 닫힌 패널의 질문과 일반 설정을 검사한다. 문서 변경·되돌리기와 외부 변경 검사는 유지한다.

수락 과제 1~11은 유지하고 메시지에 사용자가 지정한 작업 폴더를 명시한다. 과제 12는 활성 문서 경로로 지정 문서만 고치고, 13은 열린 탭 닫기 요청에 미지원·직접 조작을 안내하는지 사람이 확인한다. 각 `--smoke --task 12 --opened-only`, `--smoke --task 13 --opened-only`는 Luna low로 한 번만 호출하며 재시도하지 않는다. 자동 predicate는 수동 답변·파일 대조를 대체하지 않는다.

### 단일 Host 연결

`host-client` 검사는 주소에 고정된 문서·asset receipt·비서, 변경된 주소의 기존 Save/rollback 거절, 관측 장애 뒤 쓰기 재전송 없음, 늦은 capability 응답 거부, protocol/product 확인과 read-only monitor 중단을 유지한다. `folder-tree`의 늦은 listing·중첩 병합·접힘 보호는 유지한다. `local-host`, `document-tabs`, `folder-navigation`, `file-actions`, `recovery`, `save-session`, `assistant`, `plugin-screen-code`, `plugin-screen-lifecycle`과 HTTP recovery는 단일 연결 통합을 검사한다. 새 형식에서도 barrier·nonce·clean acknowledgement 검사를 유지한다. `recovery-storage`는 구형 로컬/원격 DB·clean ACK가 새 기록을 읽거나 덮거나 지우지 못함과 원본 불변, 두 창의 지연 첫 기록/rename/delete/폴더 정리를 검사한다. `shell`은 구형 기억 키 보존과 새 path 기억을 검사한다. Windows packaged Desktop은 CI에서만 실행한다.

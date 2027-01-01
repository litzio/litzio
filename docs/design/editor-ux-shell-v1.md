# Editor UX Shell v1

- Status: Implemented
- Last verified: 2026-12-31 — #2896의 다시 불러오기 후 복구 알림, 분리 창에서 작업 복원과 주 창 복귀, 폴더 삭제 거절 안내를 `recovery-reload`로 확인했다. 다른 절은 재검증하지 않았다.

- Scope: existing Editor interactions. [Visual Language](editor-visual-language-v1.md) and [Layout Rules v1](editor-layout-rules-v1.md) define presentation and geometry.

This document owns window, tab, panel, authoring interaction and focus behavior. UI principles and decision rules follow [DESIGN.md](../../DESIGN.md).

Brand defaults and packager overrides follow [the branding guide](../guides/branding.md) (#859). Product identity is separate from the fixed internal Host API; stored-data compatibility follows [AGENTS.md](../../AGENTS.md).

검증 이력은 [별도 기록](../reviews/editor-ux-shell-history-2026-11.md)에 보존한다.

창의 탭·복구·파일 action·계속하기·닫기 보호와 effect 순서는 App이 소유한다. 상태 없는 폴더 조회·선택기 탐색·폴더 생성·시작 위치의 HTTP 요청과 응답 검증은 [folder requests](../../apps/editor/src/shell/folder-requests.ts)에 둔다. 요청할 때의 기본 client 조회와 명시적으로 받은 client는 기존 방식대로 유지한다.

[문서 작업 대화](../../apps/editor/src/shell/DocumentOperationDialogs.tsx)는 문서 열기 거절·Reload 확인의 기존 Dialog 표시만 소유한다. 열기 거절은 사유 바로 다음 본문에 사용자 행동을 안내하고, 경로와 진단은 기술 세부 정보에 둔다. 이 컴포넌트는 hook·effect·상태를 갖지 않으며 App의 현재 값·콜백·focus ref를 그대로 받는다. 미저장 보호·다시 읽기·탭 admission과 현재 문서의 수명은 App과 기존 세션에 남는다.

## Shared file and folder dialog (#1676)

Folder opening, plugin pickPath and Figure image choice use one [picker contract](folder-picker-v1.md#behavior): click selects, double-click enters/confirms, with navigation history, breadcrumbs, sortable metadata, places and selection footer. Desktop uses the same dialog.

## Read / Edit / Source (#849)

Native document tabs start in **Edit** and expose **Read | Edit | Source**
(**읽기 | 편집 | 소스**) in their owning group's tab row. The Command Center exposes
**View: Read / Edit / Source** through the same handlers. Each tab retains its own
view while switching or moving between groups; reopening starts in Edit. This is
window-memory presentation state, absent from document settings, saved content,
recovery snapshots and restored-tab preferences. Text-mode tabs expose none of these
three switches or commands.

Read uses the same mounted `DocumentEditor`, projection, NodeViews and single
Tiptap/ProseMirror state as Edit, with `setEditable(false)`. Block hover/selection,
keyboard movement, native text selection/copy, reading previews and Outline remain
available. Ctrl/Cmd+F opens [Find in document](#find-in-document-1982) as in Edit;
browser Print/zoom shortcuts retain their native defaults while the reading surface has focus. Navigation within Read, including notification/problem navigation, stays
in Read. Since ProseMirror skips editable key handling, a Read-only DOM bridge
forwards navigation to the existing keymaps and uses ProseMirror selection APIs at
selected block boundaries. Text caret movement/extension delegates to the browser's
native Selection and maps back through ProseMirror's public position/selection APIs;
no alternate renderer or editor engine is introduced.

In Read, clicking text after a selected preview must move the reading caret
normally (#815). Edit's guard against a focus-only caret replacing its temporarily
non-editable preview selection applies only while the engine is editable.

Read hides authoring tools, formatting, block/table actions, document settings and
property forms, and disables Save (button, shortcut, command and close-confirmation
Save). A transaction filter additionally refuses every document-changing transaction,
including explicit commands, Undo/Redo and late form callbacks. Native paste/drop
cannot insert text, HTML or image assets. Reload/close keep their existing work-loss
confirmation; Cancel returns to Read, and saving requires returning to Edit first.

Unapplied forms stay mounted with their owners' draft values and registration. Read
suspends authoring UI and renders applied Equation/Mermaid source instead of the
draft. Its tab-row draft indicator remains visible; Edit restores the forms and
values. Clicking Read or opening the Command Center does not complete metadata as
an outside click. View changes do not acknowledge Save, reset history or write
recovery records. Applied work, dirty state and revision are unchanged.

`DocumentEditor`'s `readOnly` prop is also the rendering/navigation boundary for
module consumers.

## Plain text mode (#817)

Existing [plain-text files](document-support-v1.md#text-files-in-the-editor-817)
(`.txt`, `.json`, `.yaml`, `.yml`, `.toml`, `.xml`, `.ini`, `.log`) and Core-incompatible
`.md` files open automatically in a separate text tab. Under #939, non-native `.md` defaults to a view-only Markdown reading
screen with Read/Text segments in the existing tab row; Text reveals the existing
monospace textarea. Plain-text files open directly in Text without a view toggle.
The reading screen renders the current buffer, including unsaved edits. Switching
views keeps the textarea mounted and preserves its input and editing session.
A short localized notice identifies the non-native text kind. There are no
formatting/block tools, native Visual/Source views, document settings, Outline or
native pre-save comparison.

The display uses the patched markdown-it 13.0.2 with tables, disabled task-list
checkboxes, footnotes and dollar math rendered by existing KaTeX (`trust: false`).
Raw HTML is disabled (`html: false`); HTML is displayed as escaped text rather than
accepted into the DOM. Relative images follow the same [document-relative Host checks](filesystem-host-boundary-v1.md#relative-assets) as Figures in both main and detached windows. HTTP(S) images can display. Other image schemes are refused. External
HTTP(S) links use the existing external opening path; relative document links do
not navigate. Footnote links navigate only inside the reading surface. Mermaid
stays a code block. Rejected MyST directives may appear as ordinary text or code
blocks: this is a generic Markdown display, not a native-document conversion.
The reading screen reuses native Read's `document-column`, `document` paper and
`document-editor` typography, including the global Page style (Paper/Flat), document
width, margins and light/dark tokens. Markdown headings, paragraphs, lists,
quotes, tables, code and equations use the existing native classes. No Core
admission, rewrite or serialization is involved. Native authoring controls,
numbered captions and the empty frontmatter title slot are not synthesized.
Markdown images retain a display-only max-width rule and KaTeX overflow containment.
Outline remains unavailable: the existing shell panel consumes native editor
positions and session callbacks, so reuse would require changes beyond the text tab.

Text editing shares the same `document-column` and `document` paper, body width
and padding as Read, so switching views keeps the page position and text origin.
The textarea has no border, corner radius, separate background or box focus ring;
its caret follows the native document convention. It grows with the buffer and the
document viewport owns scrolling. Line numbers are not included.
All text-mode textareas use soft wrapping, including long unbroken tokens,
without horizontal scrolling or inserting stored newlines. Text editing shares
the document word-break token (Korean words stay together), also used by plain
Markdown tight-list items and table cells, with overflow-wrap
as an emergency fallback for unbroken identifiers. The mounted textarea
retains cursor, Undo, dirty state and Save/recovery behavior. Its monospace font,
size and line height follow the existing native Source convention; there is no wrap
toggle.

The common implementation follows the UI decision table's existing document
surface and Button/CopyButton controls. Native engine-owned title, table handles,
numbered captions and code language editing are intentionally absent from the
display-only Markdown surface; these account for spacing differences around those
controls. No new shared interaction or token system is introduced. The text-mode
browser scenario checks paper/flat preference, native surface classes, long-line
scrollWidth/clientWidth for `.md` and `.txt`, Undo and exact Save/Reload source.
The existing tab row retains Save, status and file actions. Other extensions retain
their existing preview/information behavior. There is no syntax highlighting, formatting
or validation of JSON, YAML or other structured text; [a JSON file](assets/plain-text-files-2625/json-1440-light.png)
uses the same surface. A plain-text file over 2 MiB does not open, and text over 2 MiB
does not save; the notification center states [the limit](assets/plain-text-files-2625/too-large-1440-ko.png)
and the typed text stays in the tab. Explorer and Command Center include
plain-text files. Explorer uses the [file type icons](#explorer-file-type-icons) and file search uses its standard file icon.
See [document kinds](document-support-v1.md#text-files-in-the-editor-817) and
[Save/recovery protection](editing-session-save-v1.md#text-editing-sessions-817).
The native Source screen remains read-only canonical Markdown from Core; it is not
the text editor and never provides a raw native-document replacement path.

## Two editor groups (#488)

There are at most two editor groups, in resizable columns separated by a 1px
structural boundary. Each has its own scrolling tablist and active-document
Read/Edit/Source, Save/status and File actions at the right. The title strip is shared.
Pointer or keyboard focus in a group's tabs, actions or document makes that group
the target of Outline, Command Center and shell shortcuts. In a split window, an open
Document panel attaches to the right edge of its focused group directly beside that
document — between the left document and the group separator when the left group is
focused, or at the right edge of the right group when the right group is focused — so
the other group never sits between a document and its Outline or gets covered by it.
When the panel is already visible and pointer focus moves to the other group, it waits
until pointer release before relocating, or before hiding when the other group shows a
tab without the panel such as a conversation or plugin screen, so the clicked control or
caret target stays under the pointer.
Both documents remain
independently scrollable and editable. The focused group's tab row uses the existing
selected-surface color as a cue; individual tab selection keeps its accent marker.
Equal filenames keep their distinguishing parent-folder labels across both groups.

With a desktop pointer, drag an openable Explorer file or an open tab into an
editor group. The tab row shows an insertion line and uses the indicated tab
order, including when reordering within a group. Dropping on the document area
targets the group under the pointer. In a single group with room to split,
dropping in the left or right third of the document area creates a new group on
that side, and the preview covers the half that group will take. The middle third
adds the tab to the current group.
Escape inside the window, release outside the targets within the window, or removal of the dragged item cancels the drag.
Releasing a tab outside the main window moves it to a [new window](#move-a-document-to-another-window-2221).
Files follow their normal Open or default plugin file action, including the
chooser when multiple default actions match. Opening a document already in a tab
reuses that tab. Moving an open tab, including a plugin screen or file-action
tab, keeps its existing session and scroll position. The moved tab receives
focus, and the existing context-menu and keyboard paths remain available.
See the [edge target](assets/drag-tabs-2200/1440-edge-light.png),
[insertion line](assets/drag-tabs-2200/1440-tab-light.png),
[dark theme](assets/drag-tabs-2200/1440-tab-dark.png), and
[1920px group layout](assets/drag-tabs-2200/1920-groups-light.png).

Floating editor controls stay inside their owning group's native document viewport,
excluding its scrollbar: text formatting, slash/insert/block menus and inline link,
reference and citation forms. Their existing 8px inset applies on each side. The shared
bounds helper caps width/height before measuring and placing the overlay, so long menus
wrap or scroll within the group. It observes that viewport as well as the overlay;
window resize, group resize/movement and document scrolling refit the same controls.
Single-group mode retains the previous window/header bounds and CSS size limits.

The tab context menu groups Open to the right and Move to other group, [Add to chat](#add-to-chat-by-tab-menu-or-drag-2787), and the close actions separately: Close, Close Others, Close to the Left and Close to the Right. These actions use the clicked tab and its group. Empty ranges are disabled. Clean tabs close immediately. Unsaved document and plugin screen tabs share the same unsaved indicator and are reviewed in order, with the remaining review count. Document tabs and [plugin screen tabs](plugin-screens-v1.md#화면의-미저장-변경-2316) with a registered save function offer Save, Don’t save and Cancel in the same dialog. The [confirmation title](editing-session-save-v1.md#switching-and-recovery) names the tab. Screen tabs without a save function ask **Discard changes to “{{name}}”?** and offer **Discard and close** and **Cancel**. Cancelling keeps the tab and its state and returns focus to the close action's origin. Unsaved screen tabs also take part in the existing detached-window and window/app exit protection. Desktop Ctrl+W closes the focused group’s active tab, including while editing. A modal dialog or an empty group blocks it. In a browser Ctrl+W belongs to the browser.

### Add to chat by tab menu or drag (#2787)

**Add to chat / 채팅에 추가** in a tab's context menu attaches the tab's saved file to a conversation, like the
Explorer's item: the same chip, the same [destination](#assistant-conversation-tabs-2349) and the same refusal by the
Host when the message is sent. The tab can be a document, a built-in time series, PDF or HTML viewer, or a plugin screen
with [a file its Host confirmed](plugin-screens-v1.md#화면이-다루는-파일-2236). Conversation tabs, tabs without a saved
file and windows without the Assistant do not show the item.

The tab and Explorer drag also accepts a drop on the Assistant panel, or on the composer of a conversation tab, using the
same area highlight. The rest of a conversation tab still takes tabs and files as [above](#two-editor-groups-488). The
file attaches to the conversation it is dropped on, once per file, and the focus moves to its message box; text already
written stays. The tab and the file stay where they are. A tab the menu does not offer the item for shows no highlight
and the not-allowed pointer there. Folders cannot be dragged.

Korean captures: [tab menu](assets/add-to-chat-2787/menu-1440-ko-light.png) ·
[tab over the panel](assets/add-to-chat-2787/drag-panel-1440-ko-dark.png) ·
[file over a conversation tab's composer](assets/add-to-chat-2787/drag-composer-1920-ko-light.png) ·
[two chips at 640px](assets/add-to-chat-2787/chips-640-ko-dark.png)

### Drop files from another program on the Assistant (#2788)

Files dragged from File Explorer or another program can be dropped on the same places as a tab, with the same highlight
and focus, also while a tab is full screen. The highlight shows for any files, since a drag does not tell which ones they
are; the drop decides. Elsewhere in a conversation tab the pointer shows not-allowed and nothing happens. Other areas keep
their own handling, such as an image dropped in a document.

In Desktop each file on disk gets the chip **Add file** would give it: the Host lists the file's folder again and limited
access takes files in favorite folders only. An image that is not on disk is added like a pasted image. A browser does not
share paths, so it adds images the same way and points to **Add file** for the rest. Desktop always connects to the Host of
the same PC, so its paths are the Host's.

Everything that can be added is added. The names and reasons of the rest, including folders, show together above the
composer. Sending waits for the check. When the composer moves to another conversation meanwhile, the result is dropped.

Korean captures: [files over the panel](assets/os-drop-2788/drag-panel-1440-ko-light.png) ·
[some files not added](assets/os-drop-2788/partial-1440-ko-dark.png) ·
[the same at 640px](assets/os-drop-2788/partial-640-ko-dark.png)

### Save as (#775)

**Save as…** uses the clicked document tab or the active tab in Command Center.
The document must have a saved file. It need not be inside an opened folder. Unsaved edits
and unapplied drafts disable the action with guidance on hover and keyboard focus.
To preserve the original, the guidance directs users to make a copy before editing.
The [save window](folder-picker-v1.md#save-window-2728) starts in
the source folder with the first available copy name and the original extension.
Its Favorites list the opened folders, and any Host folder can be chosen
without adding it to Explorer. The Host checks the chosen destination against its own path
policy. Closing a folder while the window is open does not cancel it, and the shown
location stays the one used. The form reports name conflicts
and asks for another location or a check of the references if a relative image or file
link cannot keep its target. The Host checks both document locations independently of favorites.
For Markdown opened in text mode, a small form shows the source folder as a fixed location.
The copy opens and receives focus in a new tab in
the source group, or in the main window if the source is detached, whether or not an
opened folder contains the copy. The source tab
and file stay in place. Bibliography files are excluded. Explorer retains its
same-folder Duplicate action. [Plugin screens](plugin-screens-v1.md#화면이-다루는-파일-2236)
open the copy in a new file tab for the same plugin screen and focus that tab.
The original screen tab stays open.

1440px 한국어 밝은 테마의 [탭 메뉴](assets/save-as-775/menu-1440-ko-light.png)와
[저장 창](assets/save-as-775/form-1440-ko-light.png).
일반 Markdown의 [고정된 위치](assets/ux-2315/after-02-save-location.png)와
미저장 탭의 [원본 보존 안내](assets/ux-2315/after-01-save-guidance.png).

### Move a document to another window (#2221)

**Move to new window** in the Markdown/text tab context menu and File actions moves that document to a separate single-tab window. The window uses the shared document toolbar, tab and notification center. The Activity bar, Explorer and Assistant stay in the main window. Native document tabs use the same Outline, Tables and Figures panel in either window. The panel starts closed in each detached window and remembers its open state and width changes locally for that window's lifetime. **Return to main window** appears in the same menus in the detached window.

Plugin screen tabs, including additional screens, use the same context menu actions. A screen with unsaved changes disables the move action in both directions. Hover or keyboard focus explains that the user can save or discard changes first. The new window contains the screen tab and notification center. Opening an already detached screen brings its window forward. The screen mounts again after moving in either direction. Screen-initiated navigation uses the main window and its opened folders. See the [plugin screen contract](plugin-screens-v1.md#화면을-다른-창으로-옮기기-2221).

In the main window, dropping a document or plugin screen tab outside the window does the same as **Move to new window**. This includes a drop on another Litzio window. A drop that another application accepts does not move the tab. The new window opens at the drop point. When that point is on the main window's screen, the window shifts to fit that screen. A tab whose menu action is disabled stays in place. When the menu explains why, for example unsaved screen changes, the notification center shows the same message. Tabs without the action, Explorer files and detached-window tabs do not leave a window by dragging. Windows reports Escape outside the window like a drop there, so it also moves the tab. A browser can block the new window as a pop-up; the existing guidance to allow pop-ups then appears. [Refusal for unsaved screen changes at 1440px](assets/detached-document-windows-2221/2374-drag-out-unsaved-1440-ko.png)

When both Web Locks and SharedWorker are unavailable, **Move to new window** is disabled. The tab context menu explains why on hover or keyboard focus. [Disabled menu item at 1440px](assets/detached-document-windows-2221/2222-move-unavailable-1440.png)

Both directions hand off the applied content, saved baseline and path-based recovery record after the destination can accept it. Pending document operations and unapplied property drafts must finish first. The receiving editor starts its own selection and Undo history. Opening the same normalized document in the main window asks the detached window to come forward. Relative file links from the detached document use the main window's existing file-opening flow and the document's Host. Moving or deleting the document through Explorer requires returning its tab first.

**Restore work** for the detached window’s own document uses the same [recovery checks](editing-session-save-v1.md#local-recovery-records) as the main window. Its own window lock does not redirect the action.

Creating a document at a path owned by a detached window is refused and asks that window to come forward. The main window also checks the Host's normalized path before opening the created file. Explorer and Figure properties refuse to rename an image, and Explorer refuses to move one, when a document detached from that window has unsaved work in the checked [reference scope](filesystem-host-boundary-v1.md#file-deletion-and-rename-505--504-pr-a), whichever opened folder holds it. Every image rename first shows a DangerConfirmation (Cancel first) listing the other documents it rewrites, a select of the folder to check (the document's folder from Figure properties, the image's folder from Explorer, or a wider folder holding the image), that documents outside it keep the old name, and whether the check stopped early: [Korean, light theme, 1440px](assets/image-rename-scope-2662/review-1440-ko-light.png) · [dark theme](assets/image-rename-scope-2662/review-1440-ko-dark.png). Moving an image file in Explorer shows the same confirmation with the image's folder as the default and Move actions: [light](assets/image-rename-scope-2662/move-1440-ko-light.png) · [dark](assets/image-rename-scope-2662/move-1440-ko-dark.png). The Explorer name input shows the save or return guidance beneath the filename. [Figure properties](figure-authoring-v1.md) keeps the drafts and shows the guidance in the form.

The detached document tab close button uses the existing Save, Don’t save and Cancel dialog. Window controls use the platform unload prompt. Closing a detached screen window closes its screen tab. A browser main window checks its detached documents before unloading, then requests each child to close through its own unload guard. A child that stays open keeps its tab. A newly opened main window checks the live detached owners before restoring a tab. Browsers use Web Locks for that check, or a same-origin SharedWorker on plain HTTP where Web Locks are unavailable. Desktop asks each detached window to close before closing the main window. Only the main window writes open-tab preferences. Restarting restores remembered documents and available plugin screens as main-window tabs when their detached windows have closed during shutdown. See [Desktop windows](desktop-distribution-v1.md#detached-document-windows-2221).

Korean browser captures at 1440px show the main window in [light](assets/detached-document-windows-2221/primary-1440-light.png) and [dark](assets/detached-document-windows-2221/primary-1440-dark.png), the [tab menu](assets/detached-document-windows-2221/tab-menu-1440-light.png), and the detached window in [light with the document panel open](assets/detached-document-windows-2221/detached-1440-light.png) and [dark](assets/detached-document-windows-2221/detached-1440-dark.png). The detached window also has dark captures at [640px](assets/detached-document-windows-2221/detached-640-dark.png) and [1920×1080](assets/detached-document-windows-2221/detached-1920-dark.png).

### Reopen closed tab (#2040)

Desktop Ctrl+Shift+T and the Command Center's **Reopen closed tab** command open the most recently closed tab. [Chrome reserves Ctrl+Shift+T for reopening its own tabs](https://support.google.com/chrome/answer/157179?hl=en). Use Command Center in the browser. A window remembers up to ten successful closes across its groups, including tabs closed after Save or Don't save. Cancelled and refused closes leave the history alone. Reloading or restarting clears the history.

Reopen uses the ordinary open paths for documents, PDF, HTML, [time series](timeseries-viewer-v1.md), plugin screens, Workflows, Plugins, [web tabs](#web-tabs-3032) and [conversation tabs](#assistant-conversation-tabs-2349). PDF, HTML, CSV and log tabs can reopen after their folder is removed from favorites. PDF reopening checks availability with HEAD before creating the tab. Documents are read from disk, and a plugin file tab reopens its screen for the remembered file path with a fresh request. Explorer deletion closes affected document, PDF, HTML, time series and file-action tabs without adding a close-history entry. If a file or plugin is unavailable, the window shows the reason and ends the attempt. A further invocation tries the previous entry. Reopening while a tab is full screen keeps that view active.

Command Center captures: [1440 light](assets/reopen-tab-2040/1440-light.png), [1440 dark](assets/reopen-tab-2040/1440-dark.png), [1920 light](assets/reopen-tab-2040/1920-light.png) and [1920 dark](assets/reopen-tab-2040/1920-dark.png).

Open to the right is available in tab context menus, document File actions, Explorer
document context menus and Command Center. It targets the right group, creating it
when necessary. Move to other group is available from tab/File menus and Command
Center when two groups exist. There was no tab drag interaction to extend; these
commands provide keyboard and pointer movement. An ordinary document Open targets
the focused group. Selecting an existing tab in Command Center focuses its owner.
Opening an already open document in another group moves that same tab. No second
session, editor, undo history, property draft or recovery record is created. Moving
the last tab out of a group, closing it or deleting its file removes the empty group.

Each group needs **432px** of document width, so the default 1440px window (72px Activity bar, 240px Explorer and
256px docked Outline, leaving 872px) can still show two groups. Split documents use the existing narrow
paper trailing inset (16px), preserving the 80px starting gutter. The available
document area must be at least **865px** (2 × 432px + 1px boundary), after the Activity bar,
current Explorer and single docked Outline reservation. Docked Outline reserves its width
once beside the focused group's document without reducing either group's document area
below 432px; when the left group is focused, the group separator sits between the left
group's Outline and the right group. Below 1424px, an opened overlay Outline also stays
anchored to the right edge of its focused group below the sticky header and never covers
the other group. Split commands are disabled below this
width. Resizing the window or opening a side panel below this limit merges both tab
lists in left-to-right order and retains the focused active tab. Tabs stay mounted;
unsaved content, drafts, history and each document's scroll position survive. Widening
the window does not split again automatically.

Drag the shared panel resize separator between the groups to change the left group's
share of the document area. The line previews the new boundary during the drag.
Releasing it applies the width to both groups. The separator has an accessible name and exposes the
current width and allowed range. Focus it and press Left or Right to adjust by 20px.
Double-click it to restore equal widths. The window layout remembers the ratio in
local preferences through merge, re-split and reload. Window and docked panel changes
clamp the displayed widths without replacing the remembered ratio.

Group-local Outline captures:
left document + right plugin ([1440 light](assets/outline-in-group-2148/split-doc-plugin-1440-light.png), [1440 dark](assets/outline-in-group-2148/split-doc-plugin-1440-dark.png), [1920 light](assets/outline-in-group-2148/split-doc-plugin-1920-light.png), [1920 dark](assets/outline-in-group-2148/split-doc-plugin-1920-dark.png)),
split documents left focus ([1440 light](assets/outline-in-group-2148/split-doc-doc-left-1440-light.png), [1440 dark](assets/outline-in-group-2148/split-doc-doc-left-1440-dark.png), [1920 light](assets/outline-in-group-2148/split-doc-doc-left-1920-light.png), [1920 dark](assets/outline-in-group-2148/split-doc-doc-left-1920-dark.png)),
split documents right focus ([1440 light](assets/outline-in-group-2148/split-doc-doc-right-1440-light.png), [1440 dark](assets/outline-in-group-2148/split-doc-doc-right-1440-dark.png), [1920 light](assets/outline-in-group-2148/split-doc-doc-right-1920-light.png), [1920 dark](assets/outline-in-group-2148/split-doc-doc-right-1920-dark.png)),
and single-group baseline ([1440 light](assets/outline-in-group-2148/single-group-1440-light.png), [1440 dark](assets/outline-in-group-2148/single-group-1440-dark.png), [1920 light](assets/outline-in-group-2148/single-group-1920-light.png), [1920 dark](assets/outline-in-group-2148/single-group-1920-dark.png), [640 dark](assets/outline-in-group-2148/single-group-640-dark.png)).

Group layout is page memory. The existing [navigation-only tab memory](editing-session-save-v1.md#tab-navigation-memory-383)
continues to remember flattened tab order and the focused active path, without a new
preference format or recovery mechanism. Reload restores those documents in one
group through the existing Host validation and recovery precedence. No stored-data
migration, Core semantic operation or CLI surface is needed for this editor interaction.

## Tab full screen (#2037)

The title strip keeps the Full screen and Assistant buttons at the same coordinates in both modes. Desktop's [Update button](desktop-distribution-v1.md#update-lifecycle-and-work-protection) also stays before them. The shared toggle shows the current state through its icon, accessible pressed state and F11 tooltip. The tab row's ellipsis can also enter full screen. Command Center and F11 toggle it. Browser-owned F11 stays with the browser when it takes the keystroke. The window retains its size, position and maximized state. [Desktop retains its native window controls](desktop-distribution-v1.md#tab-full-screen).

The activity bar, Explorer, title strip's brand and command search, tab rows and document navigation panel are hidden. The available area below the title actions shows the active tab of each group in a split window when both groups fit. The resize separator and ratio work the same way there. When only one group fits, the focused tab fills the area. An open Assistant keeps its width, conversation, draft and scroll. It docks or overlays at the same window-width breakpoint in both modes. The title button, Assistant shortcut and Command Center can open and close it in full screen. Tabs and panels stay mounted. Command Center can select another open tab, and Desktop also supports Ctrl+Tab and Ctrl+Shift+Tab in full screen. Closing a tab follows the existing confirmation and selection rules. Closing the final tab restores the start surface and the shell.

Escape in a menu or dialog follows that surface's dismissal rules. The full-screen shortcut handles F11 only. The window notification center remains available with the same producers and actions.

## Side panel slide (#2803)

When the user opens or closes the Explorer, the Assistant roster, the plugin list, the document navigation panel or the Assistant panel, the panel slides for `--duration-panel` with `--ease-motion`: the left ones from behind the Activity bar, the right ones from the window edge. What stands beside it (tab row, tab-row actions, page, work tab) slides with it. The entries are the Activity bar, the title-strip and tab-row buttons, Command Center, shortcuts, a panel's own close button, and any other command that shows the Assistant. [panel-motion.ts](../../apps/editor/src/shell/panel-motion.ts) owns the whole slide.

- The final layout is committed once, at the start. Only `transform` moves, so lines wrap once and scroll, caret, selection and composition stay. Everything beside the panel starts where it was seen: a page as wide as its area travels as far as the panel, a centered page only as far as its place changes.
- A closing panel is closed from the start for focus, assistive technology and the pointer (`hidden`, `inert`, `aria-expanded`), and is only drawn until it is out of sight. Input is never blocked. Pressing again half-way turns around from there.
- Below the docking widths the panel covers the document, so the panel moves alone. Beside the left one of two groups, the navigation panel comes from the edge of that group and is drawn only in its own place.
- These change at once: replacing what an open side shows (Explorer and roster, navigation and Assistant panel), start and restore, opening a folder, a panel closed as a result of another action, a new window size, a dragged width, full screen, and moving between tabs or groups. Closing the Assistant with its shortcut or Escape is immediate too, because typing goes back to the document ([DESIGN.md — Motion](../../DESIGN.md#motion)). Reduced motion makes every change immediate.
- Overlays that measure the document (selection tools, menus, Find) use its place in the final layout, not the one drawn on the way. Nothing of the slide (`transform`, clip, marker attributes) stays after it.
- The layer around the scroll box moves, not the scroll box: Chromium otherwise paints a long document whole.
- The shell's panel and split widths are not inherited into a document or a work tab: they are unset on `.document-scroll-content` and on the child of `.shell-tab`. A toggle therefore does not restyle a long document's elements. Content that needs its width measures its own box or uses a container query (#2806).

Half-way: [Explorer opening](assets/panel-motion-2803/left-opening-light.png), [navigation closing](assets/panel-motion-2803/right-closing-light.png), [Explorer over the document](assets/panel-motion-2803/narrow-over-document.png).

## 문서 글자 수 (#2041)

네이티브 문서를 열고 명령 센터에서 **글자 수**를 실행하면 공용 대화상자가 열린다. 기존 읽기 전용 Source 미리보기로 현재 적용된 본문 스냅샷을 받아 [Core 집계](document-support-v1.md#문서-글자-수-2041)를 수행한다. 대화상자에 공백 포함·제외 값 또는 미리보기를 만들 수 없는 이유를 표시하고, 닫으면 결과를 버린다. 전체화면에서도 명령 센터로 실행할 수 있다.

대화상자가 닫히는 동안 바깥을 클릭해 포커스를 옮기면 다음 키 입력은 새 위치에 들어간다. 포커스를 옮기지 않고 닫으면 명령 센터를 열기 전 위치로 돌아간다.

결과 대화상자 기준 화면(1920px) [라이트](assets/character-count-2041/dialog-1920-light.png) · [다크](assets/character-count-2041/dialog-1920-dark.png).

## Title strip and tab-row actions (#695)

The shared title strip is always exactly one `--layout-header-row` (40px): brand,
Find documents and commands, the right action group and Desktop caption reservation. The group
holds Full screen and Assistant, with Desktop's
[Update](desktop-distribution-v1.md#update-lifecycle-and-work-protection) first while an update
is ready or its download failed. Search shrinks within
its remaining width, yielding secondary location then shortcut then label; below a
22rem available title container it becomes a named search icon button. Its tooltip,
shortcut and accessible name remain unchanged. One 1px DOM bottom separator spans
the entire viewport at y=39, including the native caption reservation.

The second row is always 32px plus its 1px boundary, including the start screen with
no document. Only the tablist scrolls horizontally; Read/Edit/Source, layout toggles,
status, Save and File actions stay fixed at the right of that row. At viewport widths
up to 1024px the less frequent Wide document toggle moves into ⋯ as a checked menu
item. Outline remains a direct button so its overlay Escape/focus-return path remains
stable. The [highlight set](#highlight-sets-2020) button follows Outline in every view of non-text
document tabs. Document actions (including Save, views, split/layout controls and File actions)
are hidden when the group has no active document tab, including the empty start
screen and plugin tabs (#973). Text document tabs retain their existing subset of
actions. Pending document work retains its disabled guards. No special tab is added.

Each row receives the actions and status of its own active document. Independent tab sessions, Save/shortcut,
Source, Reload/discard, Compare, Copy path, Command center and error/conflict
MessageArea paths are retained. Explorer → search → document tabs → document actions →
content follows DOM keyboard order. Tabs retain roving navigation, close and dirty dots.

When tabs are partially or fully outside the scrolling list, a fixed compact
button shows their count (#972). Its localized accessible name and tooltip explain
that these tabs are hidden. The shared dropdown lists their names (including
same-name folder disambiguation) and dirty dots; pointer or keyboard selection
activates and reveals the chosen tab. Each split group owns its list. Resizing and
activation reveal the active tab without scrolling document content. Existing
close/move/open-right and #973 action visibility remain unchanged.

A fixed 16px status slot next to Save shows a small filled dot for unsaved work,
a check for saved, a progress glyph during operations, or a warning glyph on failure.
The complete localized status stays in the polite live region and native tooltip.
A clean Ready state leaves the slot blank; status transitions move no action.
MessageArea registration follows [Structure](#structure); notification presentation
follows [Activity bar notifications](editor-layout-rules-v1.md#activity-bar-notifications-1994).
Document semantics and CLI are unaffected.

The native overlay height and actual Windows overlay pixels remain #694's scope;
#695 preserves env(titlebar-area-*) reservation and drag/no-drag boundaries. Both
issues touch title-strip geometry, so integration must retain this fixed 40px row
and #694's separate overlay fix.

## Explorer name (#703)

The left Sidebar is named **Explorer / 탐색기**. Its heading, empty-region name,
Command center file-result category and expand/collapse command use this name.
The [Activity bar](#activity-bar-671--1817) Explorer item shows **Explorer / 탐색기**; its
accessible name and tooltip are **Collapse Explorer / 탐색기 접기** while Explorer is open and
**Expand Explorer / 탐색기 펼치기** while it is collapsed.
The shortcut guide contains no Sidebar-specific entry or binding to rename.
The folder and file menu command **Open in File Explorer / 파일 탐색기에서 열기** (#487)
still names the Windows application and keeps its existing wording.
Only display strings change: icons, geometry, command IDs, keyboard/focus behavior,
mounted tree and document semantics remain unchanged. No Core/CLI operation is needed.
## Document scroll container (#488)

Each mounted document tab owns one native `.document-scroll` viewport. Hiding a tab retains
its scroll position with its existing editor/session; closing it releases that element. Visual
and Source share the tab's viewport. No scroll position is persisted across application reloads.
`documentScrollContainer` is the single lookup for the owning viewport; shell actions can use
the focused surface, including the document start surface. Each visible document’s
viewport stays within its editor group. Hidden tabs keep their viewport.

The viewport spans the window width **below the measured tab row** (#694 follow-up).
Since #1183/#1182, Base UI ScrollArea hides native scrollbar paint while preserving
the native viewport. Its always-visible-when-needed overlay track stays within the
document's existing trailing inset, before docked navigation or at each split group's
edge ([geometry and captures](editor-layout-rules-v1.md#alignment-and-ownership)). The root does
not scroll; the DOM title strip and its bottom boundary extend across the whole viewport.
This removes interruption caused by the root scrollbar. Browser geometry/captures do not
verify native window-control overlay painting; overlay height and native
pixel verification belong to [#694](https://github.com/litzio/litzio/issues/694). Its content keeps
the existing Sidebar/Document panel insets, centered column, paper dimensions and measured
header clearance. No scrollbar width is added to shell columns or panel offsets;
overflow changes therefore leave paper, tab actions and navigation geometry unchanged.
Base UI observes viewport/content size and native scroll events for its thumb.
The sidebar, Outline/Tables/Figures and other [large scroll areas](editor-layout-rules-v1.md#alignment-and-ownership)
scroll independently with the same overlay except for the listed two-axis viewports. The scrollbar adds no tab stop and leaves
row actions, sticky headers and panel resize handles accessible. Only the visible Visual editor subscribes to document scrolling for Outline/Tables/Figures;
the same reading line, reveal pin and bottom-of-document behavior are retained.

Native DOM `scrollIntoView` and ProseMirror's ancestor scrolling now reach the owning viewport:
Outline, Find/Command center, save refusal locations (#578), cross references/endnotes, caret
reveal, list/block movement and scroll preservation retain their existing paths. Block handles
and local overlay bounds retain their capturing scroll listeners, which receive descendant
container and horizontal-table scrolling. Portaled Base UI popovers explicitly use the owning viewport as their
collision boundary, allow the library's sticky shift when resize/scroll moves the anchor out of
view, and retain its anchor/scroll tracking. Native drag edge scrolling uses
the document viewport. No per-block scroll listeners or independent editor engine are added.

PageUp/PageDown, Space/Shift+Space and Home/End also scroll the active document when focus is
in the surrounding shell. Editable controls, modal/menu keys, native button/link activation,
and independent scrollable file/Outline lists keep their own keyboard behavior. Print media
releases the fixed viewport and its overflow, removes shell navigation, and exposes the whole
active document in normal flow. Hidden tabs remain hidden.

### Explorer file type icons

Open and closed folders use `FolderOpen` and `Folder` beside the disclosure chevron. Files use `NotebookText` for `.md`, `FileType` for PDF, `FileText` for word-processing files, `FileSpreadsheet` for spreadsheets, `FileChartColumn` for slides, `FileAudio` for audio, `Image` for images, `FileCode` for HTML, code, `.json`, `.yaml`, `.yml` and `.xml`, `FileArchive` for archives, and `File` for other files including `.txt`, `.toml`, `.ini` and `.log`. Extension matching is case-insensitive. File icon colors follow the [visual language](editor-visual-language-v1.md#tokens-and-palette).

A file that would show `File` shows the icon [its plugin file action declares](plugin-stage1-v1.md#신분증-아이콘-2737) when exactly one enabled plugin action [opens it by default](#plugin-file-actions-2018). When several plugins tie for the default, or the plugin is turned off or removed, it shows `File`. Files with another icon in the list above keep it. The color stays that of other files. The [folder picker and save window](folder-picker-v1.md#behavior) choose the plugin icon by the same rule (#2737).

[Explorer and save window, 1440 light](assets/plugin-file-icons-2737/after-1440-light.png) · [dark](assets/plugin-file-icons-2737/after-1440-dark.png) · [before](assets/plugin-file-icons-2737/before-1440-light.png)

[한국어 1440px 라이트](assets/explorer-file-cues-2296/after-light.png) · [다크](assets/explorer-file-cues-2296/after-dark.png) · [변경 전 라이트](assets/explorer-file-cues-2296/before-light.png)

## Explorer path copying (#1336)

File, folder and opened-folder header context menus offer Copy path and Copy relative
path before file mutations. The full path belongs to the target Host; relative paths
start at the opened folder, use `/`, and use `.` for that folder itself. The header
More menu shares these actions; the separately maintained child-folder More menu is
unchanged. Clipboard success and failure use the existing App path-copy notifications.
This Editor clipboard interaction has no CLI counterpart.

## Folder context menus (#1011 / #1012)

Right-clicking an opened root header offers New document, New folder, Open folder,
Open in File Explorer (when supported), Refresh and Close folder through the shared
ContextMenu. Its action definitions are shared with the existing header + and More
menu; the + remains the New document shortcut. Existing More-button keyboard access
and shared ContextMenu Shift+F10/Menu-key handling remain available.
Folder context menus separate creation, opening, path copying, refresh and closing or deletion
where those actions are available.

Right-clicking Explorer blank space uses that root's actions when exactly one root
is open. With zero or multiple roots it offers only Open folder, avoiding an ambiguous
creation destination. File menus retain their target-specific actions. Child-folder
right-click (#1064) reuses the same definitions for New document, New folder and
Open in File Explorer (when supported), targeting the clicked folder exactly.
Refresh is omitted because the existing handler refreshes opened roots only; Open
folder and Close folder remain root-only. Rename and move are not offered. #1401 adds the child-folder Trash action below. No new common interaction
is introduced; this is the existing U20/P10 action-menu surface without exceptions.

## Folder Explorer menu (#487)

Each opened folder's More actions menu offers **Sort all folders by** / **모든 폴더 정렬 기준**.
**Name** is the default and uses natural name order. **Type** groups files by
extension in alphabetical order, ignoring extension case and placing files
without an extension last. **Date modified** puts the most recent files first
and files without a date last. While refreshed dates are pending, rows with the
same path and kind keep their previous dates. Files within an extension group or sharing a date
use name order. In every mode, folders appear first in name order. The app
remembers one choice for all Explorer folders across reloads. Sorting preserves
the current selection, subfolder expansion, and scroll position.

Korean 1440px examples show the [sort menu](assets/ux-2315/after-06-sort-menu.png) and the type order in
[light](assets/explorer-sort-2297/after-list-light.png) and [dark](assets/explorer-sort-2297/after-list-dark.png).

When Desktop exposes `openFolderInExplorer`, every opened root's More actions menu adds
**Open in File Explorer** / **파일 탐색기에서 열기** between Open folder and Refresh.
Each child-folder row also offers More actions with this command. It uses the shared compact
button and action menu components; activating it does not expand/collapse the folder.
Vite and HTTP omit the Explorer command but retain the child-folder menu for other actions.
Folder right-click menus remain outside the body-menu scope of #223. Failure shows the existing localized error surface.
Closing a folder leaves its documents open. In the primary Desktop window the
active Markdown or text tab's **File actions** menu offers the same command before
**Copy path**. It selects the file even when its folder is absent from favorites.
See the [light](assets/reveal-tab-2662/after-light.png) and [dark](assets/reveal-tab-2662/after-dark.png) menus.

Browser verification uses a stand-in Desktop bridge and checks root, child and file paths, browser absence,
selection from a tab after closing its folder and failure notification; it does not execute Explorer. A 1440px menu
capture is retained in the [menu screenshot](../reviews/assets/reveal-folder-487-1440.png).
Windows folder opening, file selection and deleted-target failures require manual acceptance. See the [Desktop boundary](desktop-distribution-v1.md#open-folders-in-file-explorer-487).

## Child-folder Trash (#1401)

Only child folders below an opened Root offer Delete folder… through the existing
ContextMenu and row More actions menu. Both use the same target actions; the opened Root
still offers Close folder only. `host-capabilities.fileDeletion` must be `trash`.
Otherwise Delete folder… remains unavailable with a hover/focus Tooltip explaining that
OS Trash is required. No permanent folder deletion or assistant tool is provided.

The shared DangerConfirmation names the folder and counts all contained files (including
hidden files), whatever their number. Cancel has initial focus. While the Host checks the contents the dialog
says so and the move stays disabled; Cancel closes the dialog and stops the check. A folder with an unreadable
item shows “at least N” and an incomplete count. The dialog states that the Host checks saved documents under the target's immediate
parent. It names native documents outside the target that reference its images.
This warning does not block the move. Documents beyond that parent are outside the check. Unreadable/non-native documents and
inspection limits produce an explicit incomplete-reference warning.
[Folder confirmation in Korean, dark theme, 1440px](assets/explorer-targets-2662/after-trash-1440-ko-dark.png).
After confirmation, the move follows [Deleting without waiting](#deleting-without-waiting-2811).

Unsaved document tabs and file-action screen tabs in this window protect their files from folder deletion.
A quick save awaiting confirmation or left unverified still protects the document. A recovery copy
belonging to an open tab also protects it after Reload or a return from another window.
Once the save is confirmed and the copy cleared, the clean document can move with its folder.
The dialog names the affected files. It asks users to save documents or to save or discard
changes when the folder contains a file opened in an unsaved screen. For a recovery copy retained
across Reload, it directs users to **Review recovery** in Notifications or to reopen the file.
The [recovery flow](editing-session-save-v1.md#local-recovery-records) handles review and restoration.
Once the affected tabs are clean, confirmation moves the entire folder once through the Host OS adapter.
Confirmation carries a complete folder-state revision; a subsequent content/list change refuses
and asks the user to check the folder and delete it again. Incomplete state inspection disables the
move rather than authorizing an unchecked folder. Success closes tabs only for paths the Host confirms inside the trashed folder, removes matching local recovery records and refreshes loaded
parent listings.
Opened Root preferences are unchanged; descendant cache entries are no longer reachable.
A failed or interrupted OS call may have moved some items: retain tabs/recovery and tell the
user to inspect the source and OS Trash before retrying. Other windows use the existing file
operation boundary. [Host/CLI receipt](filesystem-host-boundary-v1.md#child-folder-trash-1401).

## File context menu (#505 / #504 PR A)

Each file tree row (native/foreign document, image or other file) offers Duplicate, Rename… and Delete file…
in a shared Base UI ContextMenu. Right click and focused-row Shift+F10 / Menu key open the
same [file menu](../reviews/assets/reveal-file-2478/after.png). When Desktop exposes `showFileInExplorer`, every file row
offers **Open in File Explorer** / **파일 탐색기에서 열기** in the opening group,
after Open to the right when present. It opens the containing folder and selects
the clicked file. A rejected request shows a localized file error. Vite and HTTP
omit the command. These file targets suppress the browser context menu;
the document body follows the [block context-menu boundary](#body-block-context-menu-223),
while Outline retains native behavior; child-folder rows, opened root headers and
Explorer blank space follow the folder context-menu contract above. There are no new ellipsis,
toolbar, F2 or Delete entries. Target-local data supplies IDs, labels, icons, visibility and execution;
there is no global registry. Separators distinguish opening, chat and information, plugin
actions, path copying, and duplicate/rename/delete. The shared ContextMenu inserts a separator only
between adjacent visible action groups. Keyboard menu navigation is independent of tree arrows; Escape
restores the target row. Choosing Rename hands focus to its name input. Choosing Delete hands focus to its confirmation dialog.

[Rename](#explorer-name-input-2409) edits the existing file row and selects its stem.
Image rename updates saved native Figure references
under the opened folder. Dirty referring tabs in this window refuse with document names and
save-first guidance; clean affected tabs reload before the name input closes. Skipped unreadable or
non-native Markdown files are named in a notice. [Host checking and rollback](filesystem-host-boundary-v1.md#referenced-image-rename-504-pr-b)
include saved and applied unsaved work; [session behavior](editing-session-save-v1.md#referenced-image-rename-504)
defines the same-window boundary and other-window Save conflicts.

Deletion pins the file and parent at confirmation time. A changed target requires fresh confirmation.
The dialog names the file and distinguishes permanent deletion in Vite from OS Trash on
the HTTP daemon and Desktop. When Trash is unavailable on a Trash-only Host, both file and child-folder deletion are disabled. Hover or focus shows the [unavailable Trash message](assets/trash-probe-2837/after-1440-ko-dark.png). An open confirmation also disables the move. Only explicit `permanent` enables permanent file deletion. A dirty document or file-action screen for the file adds a warning
about unsaved changes and uses Delete and discard changes. Cancel has initial focus. Success closes the deleted file's tabs
and removes all local recovery records for that path. An inactive deletion leaves the active tab intact.

### Deleting without waiting (#2811)

Confirming a file or folder deletion closes the dialog as soon as the request is on its way. The dialog stays
open only for a refusal this window already knows: unsaved work in the folder, a document or screen in a detached
window, another file operation, or a tab that holds the item under a different letter case or separator of a drive or
UNC path. Such a tab is named and must be closed first. It is never locked or closed on that resemblance alone.

Until the Host replies, the row stays in the tree. It is dimmed, a spinner takes the place of its icon, and assistive
technology reads it as busy with the description Deleting…. Items inside a folder are dimmed too. None of them can be
opened, renamed, dragged or deleted again, and nothing can be created inside. The same applies to every other way to
open the file, including recent files, closed tabs, links, the Assistant and the command line. A folder holding a
pending item waits for it. Other items can be deleted at the same time. This window sends at most three deletions to
the Host at once, so Save and Open keep a connection.

[Deleting a file and a folder in Korean, 1440px, light](assets/background-delete-2811/after-deleting-1440-ko-light.png) /
[dark](assets/background-delete-2811/after-deleting-1440-ko-dark.png).

Focus moves when the dialog closes: to the next row that stays, else the previous one, else the folder disclosure.
The end of a deletion moves focus only when it is still on a row or in a tab that disappears.

Only the open tabs of the item are locked. They show Deleting…, keep their content, history and selection, and can still
be moved or closed. Closing one with unsaved changes asks for confirmation without offering Save. The rest of the window
works as usual, and closing or reloading the window and restarting for an update treat the deletion as a file operation
in progress.

A failure returns the row and its tabs to normal and leaves one notification with the item's name and the reason.
[Failure in Korean, 1440px](assets/background-delete-2811/after-failure-1440-ko-light.png). Success shows no
notification.

Rename updates open tab paths and titles, including case-only changes. The final extension is preserved.
Opening the new path selects the existing viewer tab. A different file at the old path opens separately.
PDF reloads at the same page and zoom, HTML reloads from the new location, and the
[time series viewer](timeseries-viewer-v1.md) keeps its reading settings and graph state.
For documents, Rename updates session locators and matching recovery record/snapshot paths
without rereading the file or replacing its Tiptap editor. Unsaved content, property drafts, selection
and Undo/Redo remain. Existing Figure NodeViews, future image uploads and asset callbacks read
the new locator. Both operations update remembered tab navigation and loaded parent listings.
After Rename, focus returns to the renamed row, including when it first appears as the name input
closes. The file-operation inert guard is removed in the same DOM commit, before the Explorer's
layout focus restoration (#999).
Recovery storage failure after a completed disk operation is reported explicitly for manual review.

### Image rename guidance (#504)

The name input’s error names unsaved referring tabs and asks the user to save them. [Referenced image rename](filesystem-host-boundary-v1.md#referenced-image-rename-504-pr-b) owns preflight and rollback.

### Explorer file move (#2201)

Drag a file onto a folder row or heading in any Explorer tree on this Host.
Dropping on empty Explorer space moves it to its own tree's root.
When moving a document or a referenced image would break a relative reference,
the [notification](assets/relocation-2662/after-1440-ko-dark.png) suggests choosing
another folder or checking the references. A valid target
uses the same interaction-color highlight as the document drop area. The shared native
drag session still opens eligible files when dropped in the document area. The move
refreshes both parents and reveals the destination in the Explorer. Open PDF, HTML and time series
tabs follow the destination with the same viewer behavior as Rename. The notification
center asks the user to save a dirty document before moving it and reports successful
moves with any updated or skipped documents. [Host operation](filesystem-host-boundary-v1.md#file-move-2201) ·
[tab and recovery behavior](editing-session-save-v1.md#explorer-file-move-2201).

1440px 한국어 화면에서 [끌기 밝음](assets/file-move-2201/drag-1440-ko-light.png) ·
[끌기 어두움](assets/file-move-2201/drag-1440-ko-dark.png) ·
[결과 밝음](assets/file-move-2201/result-1440-ko-light.png) ·
[결과 어두움](assets/file-move-2201/result-1440-ko-dark.png)을 확인한다.

### Explorer duplicate (#2237)

Duplicate in a file row's context menu copies the file into its own folder as
`<name> (사본).<ext>`, then `(사본 2)` and so on. Folders do not offer it. The copy is made from the
saved file; an open tab's unsaved changes stay in that tab and are not copied. The menu item's
hover/keyboard-focus Tooltip says the copy uses the saved content. The Explorer lists and focuses
the copy and focuses its inline Rename input without opening a tab. Cancel keeps the copy
with its generated name. Failures before the copy exists use the notification center. [Host operation](filesystem-host-boundary-v1.md#file-duplicate-2237).

1440px 한국어 밝은 화면에서 [메뉴와 안내](assets/explorer-duplicate-2237/menu-1440-ko-light.png) ·
[사본의 이름 바꾸기](assets/explorer-inline-2409/duplicate-rename-1440-ko-light.png)를 확인한다.

## Document settings placement (#554)

The Sidebar browses opened folders and documents. Under #580's owner decision, the
document status, heading numbering, caption numbering, reference style and bibliography connection live in a
collapsed **Document settings / 문서 설정** block at the very top of the paper,
before the title. Its one-line summary shows current settings and connected bibliography filenames.
A document with status always shows a shared `Status` indicator (Draft / In review / Approved),
including when collapsed or read-only; a document without status has no indicator.
Expanded settings use `SettingsRow`, `SettingsSelect` and `SettingsSwitch` in two aligned
property columns with equal row heights and control starts. The three selects share a 20rem preferred width (the existing `--layout-reading-preview-width` token) and shrink to the available right column. Status offers None / Draft /
In review / Approved. Heading numbering is one switch. Caption numbering offers Automatic /
Fixed, with a disabled Mixed current option when appropriate. Reference style choices include
actual Figure/Table/Equation examples. The bibliography filename precedes its Connect button.
There are no persistent helper descriptions; mixed numbering guidance is available on hover/focus.
The document-specific column alignment reuses existing tokens and controls.

The block is outside ProseMirror content, like Add a title. It cannot enter document
text, Copy or caret navigation. Opening/collapsing leaves document state, selection,
history and property drafts intact. Enter/Space operates the disclosure; Tab reaches
each control; native select keyboard navigation chooses values; Escape within the block
collapses it and focuses its disclosure. Native choice popups handle their own Escape.
Expansion starts collapsed for each newly opened tab and lasts only for that tab's
session; tab switches and Visual/Source switches preserve it without storage.
Read-only documents show only the summary and status; the start screen and Source show no block.
Pending work disables all field controls.

Command Center’s `Document settings…` command closes the overlay, scrolls to the
block, expands it and focuses its disclosure. It retains its existing no-document/busy/Source availability. A document
without a connected bibliography file hides the bibliography row. When a bibliography is
connected, the row opens the existing connection dialog and returns focus to that row's
Connect button after selection or dismissal. The existing References-region connection
and the command-center `Connect bibliography…` item remain available.

Settings still use the same editor/Core operations, dirty indication, Save and save
failure handling. Status changes use the existing editor snapshot/SupportedEdits path and Core `updateDocumentStatus` at Save, including removal with null. Each status change is one Undo/Redo step; it does not restrict editing. Core/CLI status semantics follow [Document support](document-support-v1.md). No device preference changes.
Wide document belongs to the tab-row actions, folding into ⋯ at narrow widths (#695).
The title strip stays 40px at all supported widths; search retains #556's reduction order
before becoming icon-only.

The gutter geometry observes the document-settings block as well as paper/editor sizes. After an editor transaction it re-measures only the changed and selected blocks, the block after each and the last block, and measures every block again when any of them moved, the block count changed, more changed blocks than a small limit were found or save-error locations are shown (#1801). Outline reschedules its reading reporter when that block resizes. Inline text menus dismiss on outside interaction; property popovers retain their DOM anchors.

Current document settings examples:
[expanded English/light](assets/document-settings-1721/after-draft-en-light-1440-expanded.png),
[collapsed English/light](assets/document-settings-1721/after-draft-en-light-1440-collapsed.png),
[expanded Korean/dark](assets/document-settings-1721/after-draft-ko-dark-1440-expanded.png),
[collapsed Korean/dark](assets/document-settings-1721/after-draft-ko-dark-1440-collapsed.png),
[no status](assets/document-settings-1721/after-none-en-light-1440-expanded.png),
[no status collapsed](assets/document-settings-1721/after-none-en-light-1440-collapsed.png),
[no status Korean/dark](assets/document-settings-1721/after-none-ko-dark-1440-expanded.png),
[no status Korean/dark collapsed](assets/document-settings-1721/after-none-ko-dark-1440-collapsed.png),
[640px](assets/document-settings-1721/after-draft-ko-dark-640-expanded.png),
[640px collapsed](assets/document-settings-1721/after-draft-ko-dark-640-collapsed.png),
[640px no status](assets/document-settings-1721/after-none-ko-dark-640-expanded.png),
[640px no status collapsed](assets/document-settings-1721/after-none-ko-dark-640-collapsed.png),
[bibliography connection](assets/document-settings-1721/after-bibliography-ko-dark-640.png).

## Sidebar and native title bar (#582 / #605)

The approved explorer layout puts only **Explorer / 탐색기** in the header; the Activity bar owns collapse and expand.
Each opened folder shows **New document… / 새 문서…** and its More actions
menu (New folder…, Open folder…, Refresh, Close folder, in that order). There is no additional New document row while
a folder is open. Empty Explorer retains Open folder… and New document…. Start and
command-center entries use the same [New document form](#new-document-entry-553).
Cancel returns to the invoking button or, if unavailable, the Activity bar Explorer item. Menu-originated dialogs return to that
folder's More actions trigger. Each opened root has the same chevron, folder icon and name,
regular typography, 28px row and spacing as child folders, at visual depth zero, without extra
heading or inter-section gaps. Root actions remain visible without hover. The full opened-root header uses the same
rounded hover surface (`--id-color-surface-hover`, `--id-radius-md`) as child-folder rows
(#1113). The chevron and item icon occupy separate slots and file and folder names align at the same visual depth. Children start one visual step deeper. Root-only actions stay right-aligned on that row; long names ellipsize
with the full path in `title`. Existing section/disclosure/tree/treeitem semantics, ARIA levels
and #425 collapse memory remain unchanged. Tab order follows the visual order from disclosure
through the two actions to the retained tree stop.

The first row is one full-width title strip (#647): the existing Desktop SVG icon and
**`Litzio`** at the left, window-centered search, and native caption
buttons at the right in Desktop. HTTP Host uses the same arrangement with zero caption
reservation and no native window dragging. The brand fits its content and keeps its icon centered above the Activity bar column; collapsing Explorer retains only the icon.
The Activity bar starts on the second row, directly below the icon, and its Explorer item keeps the
Explorer-navigation location, accessible name, aria-expanded and keyboard focus return without making the
brand an additional action. DOM tab order follows the Activity bar (one Tab stop), Explorer controls, title-strip search, document tabs, document actions/content, then
document navigation; the brand adds no tab stop.

The Explorer heading and the Outline / Tables / Figures tab row begin directly below the title
strip, aligned with the document tab row and its bottom boundary. The panel has an accessible
Outline heading. Below the docking width the opened panel overlays below the measured sticky header, leaving the
document tabs, messages and title-strip controls usable.

The title strip stays 40px at every supported width. Document actions and compact status
belong to the fixed tab row ([#695](#title-strip-and-tab-row-actions-695)). CSS Window Controls Overlay geometry
reserves native caption width in the title strip once, independently of Outline state.
Its single 1px bottom separator spans the full viewport, including the reservation (#635/#636).
The second-row headers are not drag regions. Title-strip empty space and brand drag the
native window and retain native double-click maximize; controls use no-drag. Shared UI
portal popups, positioners and dialog backdrops also use no-drag, including Command Center
and Recovery. Dropdown/context menus retain Base UI's outside interaction without an added
full-screen pointer-catching backdrop. While any shared menu is open, the title strip and
TopBar themselves use no-drag; closing it restores dragging. Settings uses the shared no-drag dialog and backdrop. Existing surface-subtle and
native caption color synchronization remain unchanged. Native drag/double-click behavior
requires packaged Desktop verification; browser mocks inspect geometry and CSS boundaries.

The active filename sets `document.title` to `<filename> — Litzio`, or `Litzio` without
a document, including tab switches, renames and last-tab closure. Outline retains #590's
toggle-only close and Escape/focus behavior; its second-row tabs name the navigation choices, with no new navigation mode here. These changes are interface-only: no Core semantic
operation or CLI parity command is needed.

## Structure

The Activity bar has a Settings entry in both Explorer states (also available through the command center), opening the [Settings modal](#settings-modal-2410). The start screen adds a minimal recovery list/empty state; matching Open offers the newest record in a shared recovery dialog. Standing recording failures use MessageArea. The [recovery contract](editing-session-save-v1.md#local-recovery-records) owns retention and lifecycle. The typed Desktop bridge additionally provides Settings → Updates and About, and the title strip's Update button. Its appearance does not take editor focus. Version/channel/progress/retry/restart policy is defined by [Desktop distribution](desktop-distribution-v1.md).

Each document tab keeps one Tiptap/ProseMirror document state owning selection, history and editing; typed blocks use NodeViews and overlays.

The shell has three responsibilities: the Sidebar on the left browses opened folders and files (which document), the document column in the center is authoring (what is edited), and the Document panel on the right is navigation inside the open document (where in it).

| Area | Current behavior |
| --- | --- |
| Sidebar | Explorer in the header, followed by file navigation; no duplicate New document row with opened folders (#582). There is no Explorer / Display switch. The always-visible [Activity bar](#activity-bar-671--1817) to its left owns collapse/expand, screen entries and Settings; its Explorer item's accessible name and tooltip (Collapse Explorer / Expand Explorer) describe the action rather than only naming the panel. In the main window its Assistant item shows the [Assistant roster](#assistant-roster-2344--2351) and its Plugins item shows the [plugin list](#plugin-settings-2125), in place of the Explorer header and files. Settings Escape returns focus to its opening button. Explorer contains the opened folders (#112, [ADR-0009](../adr/0009-multiple-opened-folders.md)), each a non-overlapping root section in opening order (ancestor absorption takes the first absorbed position; [#702](#non-overlapping-opened-folders-702)), or, without any, guidance followed by the browser's recent folders (name, full path in `title`): one click lists that folder like Open folder, without opening a document. User-controlled collapse/expand through the Activity bar; collapsed Explorer takes no width. No workspace or placeholder navigation. Each folder heading names its folder (disclosure button and name, full path in `title`; [section visibility](#collapsible-folder-sections-425)) with `+` (New document…) and a `⋯` menu containing New folder…, Open folder…, Refresh and Close folder (removes only that folder; tabs stay open). Open folder… adds an unrelated folder; one already open is listed again in place. A descendant is revealed in its ancestor tree, and a new ancestor absorbs its descendant sections ([#702](#non-overlapping-opened-folders-702)). With no opened folder, the empty Explorer panel offers Open folder… and New document…. Below each heading is a folder tree; file listing and activation follow [Folder files and image preview](#folder-files-and-image-preview-217). The tree shows [folder state and file type icons](#explorer-file-type-icons). Markdown entries are classified when opened ([Folder listing](filesystem-host-boundary-v1.md#folder-listing-v1-112)). On explicit active-document path changes, the containing sections and folders above it expand in each opened folder containing it; a document elsewhere adds nothing to the trees. The opened folders' paths are browser preferences: on start they are listed again in order, and one the Host refuses or no longer has is left out quietly. Child-folder expansion is page state only. Root section collapse is an origin-specific preference restored on Reload/Desktop restart; startup document restoration respects it. Opening document settings, collapsing the sidebar or showing the Assistant roster or plugins retains the mounted tree, its expansion, scroll and keyboard stop, without listing again. The tree takes the remaining height and scrolls by itself; the open document uses the shared selected surface/text with 600 semibold as a non-color cue, without a left marker there and Close folder removes it. Keyboard: Up/Down, Home/End move through visible items; Right expands a folder or moves into it; Left collapses it or moves to the parent; Enter or Space opens a document or toggles a folder. Explorer does not list the open document separately: the tab row and TopBar name it. |
| Document settings | Collapsed value summary at the top of the paper, before the title and outside ProseMirror (#580). Expands into grouped field rows for Number headings (H1–H6), Reference style (Default, Concise, Formal, Korean; unmatched values show Custom) with notation previews, and Connect bibliography…. Reuses existing operations, history, dirty indication and Save under the [numbering](heading-numbering-v1.md) and [bibliography](citations-v1.md#connect-and-disconnect-bibliography-files-438) contracts. Command center reveals/expands/focuses it. Field controls disable during pending work; Source/start omit the block and read-only shows only summary. Escape inside collapses and focuses the disclosure; the style menu handles its own Escape first. Bibliography uses the existing connection dialog with return to the row’s Connect button. Expansion is per-tab session only. Opening/collapsing preserves editor instance, selection, history and unapplied drafts. App Settings remains separate and has no document-settings entry (#669). |
| Document panel | Outline, Tables and Figures navigation (#613), with 600 semibold, themed surface and segment shadow for the selected tab, muted inactive labels and reserved semibold label width (#620), titled Outline, with no internal close button (#590). The tab-row Outline toggle opens and closes it. The outline is derived from the editor document, indents 12px per level below H1 up to three levels and wraps labels to two lines, marks the section being read with selected background/text and 600 semibold (no left marker, #515); a hidden semibold copy reserves its two-line text extent to prevent selection height jumps. The current item stays inside the list's visible area. The list scrolls by itself and is never written to the document. Table/Figure items reuse the body caption prefix and Core reference template (for example `Table 1. Caption`), including in Korean UI; a missing caption shows only the number. Outline appears only when the focused tab has a native document, including a document with no headings. On the start screen it takes no space. Reopening a document restores the current layout’s open/closed choice. At 1424px and wider the panel is docked and defaults to open; below 1424px it starts closed and, opened, overlays the document below the sticky header instead of narrowing it, so Save, File actions and the Outline toggle stay usable; Escape closes it and returns focus to the tab-row Outline toggle. In a split window, the panel (whether docked or overlaid) attaches to the right edge of the focused group beside its document rather than past the other group, without changing single-group placement or open/closed visibility rules. The docking width is independent of the 1100px Sidebar boundary. Entering the overlay layout always closes it. Returning to docked restores the user's last explicit docked open/closed choice, or opens by default if none exists. Overlay interactions do not overwrite that choice. Open/closed is page memory only and resets on reload; no persistent preference is added. |
| TopBar | Shared single-row brand/search/caption strip; document actions and compact status belong to their owning tab row. See [#695](#title-strip-and-tab-row-actions-695) for responsive search, menu guards and status. Save, Source, Compare, Reload/discard, Copy path and layout preferences retain their existing operations and shortcuts. |
| Document tabs | Fixed second row below the title strip, with a flat current accent marker (#581). Filename, dirty dot, close button and full-path tooltip; same-named files show the distinguishing parent folder. Only the tablist scrolls; its active-document actions remain fixed to its right (#695). Accessible tablist/tab/tabpanel relationships, Left/Right/Home/End switching and Delete to close remain. Closing selects the right neighbour, else left; an inactive close keeps the current tab. |
#1994: the window NotificationCenter button is in the Activity bar's bottom group,
directly above Settings, across workbench tabs. Its manual popover
opens to the button's right; automatic cards rise from the window's lower edge just
right of the Activity bar, without covering title-strip or tab-row actions.
Both are temporary overlays;
closed-button/document rectangles do not overlap and document viewport/minimum
heights are unchanged. The notification DOM remains outside the shell history
boundary. [Current geometry and interaction](editor-layout-rules-v1.md#activity-bar-notifications-1994)
and [P07](ui-patterns-v1.md#p07-입력-오류와-알림-센터) own notification presentation.

The main window derives one card per background Assistant conversation waiting for a question or approval, or with an unread failure, from its shared conversation list and read marks. The card opens the conversation through the quick-switch path. The card leaves the center when the conversation is shown, the wait ends, or the failure is read. See [Assistant conversations and display](main-agent-v1.md#대화와-표시).

| MessageArea | Registers load/save errors, conflict and temporary notices with the window NotificationCenter; renders no row below tabs. Same-source/context/severity/type notifications form a collapsible counted group when there are multiple items; singleton rows retain existing actions. Dismissing the last item collapses the center and returns focus to its button; manually opening the empty center still shows its empty state (#1005, #986; grouping and lifecycle details in P07). Table deletion retains its existing five-second notice and Undo lifecycle. Unapplied draft context instead appears as a separate short status immediately left of Save in the owning tab row (#839): a reserved icon slot at every width, full Save/Source explanation on hover/focus and in the accessible name. It stays available in Read, Edit and Source, takes no document height, and has no jump-to-draft action. [P07](ui-patterns-v1.md#p07-입력-오류와-알림-센터) owns the message classification. |
| Document | Continuous white writing surface with a subtle edge on a muted canvas, extending at least to the bottom of the viewport minus its outer gap. Block tools occupy its gutter. Empty editable documents expose a first-line hint and `+`. No fixed formatting toolbar. |

General file navigation is Open folder… followed by choosing a `.md` or [plain-text file](document-support-v1.md#text-files-in-the-editor-817) in the sidebar tree. Closing the folder dialog returns focus to the control that opened it. Open folder uses the shared [file dialog contract](folder-picker-v1.md#behavior). A document clicked in the folder opens through Open and its checks ([Folder listing v1](filesystem-host-boundary-v1.md#folder-listing-v1-112)). Source previews canonical Markdown read-only. Long source lines, including unbroken URLs/words, soft-wrap to the available width without horizontal scrolling (#476). Line numbers count Markdown lines only; continuations align with their line's text and have no new number. Wrapping changes no document text or saved content, inserts no copied characters or line breaks, and the generated numbers are never copied. Native selection/Copy retains its existing omission of the terminal newline in Chromium. Source does not replace or reconstruct that tab's visual editor state. Pending Source work blocks switching tabs within its group. Unapplied drafts remain unsaved while Save/Source use applied content; Reload explicitly confirms discarding local work. See [Editing session and Save v1](editing-session-save-v1.md). Clean loaded state is silent; document changes/drafts show `Unsaved changes`. `Saved` is shown only following a successful save with no remaining edits. Saving/errors/conflict retain their meaning; there is no autosave.

Opening another document or the folder heading's `+` opens a new tab after Host success; an already-open
normalized path activates its existing tab in the requested group without a Host GET when the requested path matches exactly. Other
spellings still use Host normalization. Neither Open/New nor tab switching asks to discard work. Switching
retains history, block property drafts, selection, scroll and view; transient inline link/math inputs
close on blur as within one document. Pending Save/Source/assets block tab switching within their group; Open/New and close confirmation retain their operation guards. Focus can still move between visible documents. **Save / Don't save / Cancel** is used for closing one dirty tab. Failed Save, Cancel, or newer
applied edits after Save keep that tab. Inactive tabs keep their state with overlays and measurement
suspended. Browser unload and Desktop close/update inspect all tabs. See the
[editing-session contract](editing-session-save-v1.md#switching-and-recovery).

On Reload or Desktop restart, flattened tab paths, order and focused active identity are restored in one group from browser
preferences, after opened-folder restoration. Missing/refused/non-native documents are quietly
excluded; no document content, cursor or undo is remembered here. Explicit URL/Desktop launch paths
win over remembered tabs, and unsaved recovery records retain their existing review flow rather than
being opened automatically from disk. Restoration alone does not rewrite preferences; successful
user Open/New, Close, recovery Restore or tab selection remembers the current list. An empty list
keeps the start screen. See [startup precedence and recovery](editing-session-save-v1.md#tab-navigation-memory-383).

### Explorer name input (#2409)

A folder heading's `+` starts a document at that root. Folder menus start a document
or folder as the first child of their target, expanding it as needed. File Rename
replaces the name in its existing row. The original filename is filled and the
stem is selected. The Host preserves the extension. Enter confirms, and submitting
the original name closes the input without a write. A composing Enter belongs to
the IME, and navigation keys edit the input while it has focus.

Esc, leaving the input or clicking outside cancels the draft before submission and
returns focus to the invoking button or row. Only one name input is active per
Explorer. After Enter the input waits for the Host result. A rejected name or
request keeps the value and focus and shows [FieldError](ui-patterns-v1.md#p07-입력-오류와-알림-센터)
anchored to the input without shifting tree rows. Successful creation focuses the
new document's first paragraph or the new folder row. Successful rename focuses
the renamed row. The same row and controls work in the narrow Explorer overlay.
See [Folder New](folder-picker-v1.md#new-document-in-a-sidebar-folder).

1440px 한국어 밝은 화면에서 [이름 바꾸기](assets/explorer-inline-2409/rename-1440-light.png)와
[잘못된 이름 오류](assets/explorer-inline-2409/error-1440-light.png)를 확인한다.

### New document entry (#553)

The [greeting](#user-button-2797) sits beside the actions. **New document… / 새 문서…** is the primary
button (variants follow [DESIGN.md — Components](../../DESIGN.md#components)), followed by **Open folder… / 폴더 열기…**. Empty Files always offers Open folder… and offers New document… only while the start screen is absent; opened folders collect their creation actions in the folder heading (#582). The command center offers **New document… / 새 문서…**
with Korean and English document/file aliases, available without an open document and disabled
during pending work or a close confirmation.

The [save window](folder-picker-v1.md#save-window-2728) starts in the current document's
folder when it is inside a favorite, otherwise in the first favorite, or at Host places
with no favorite. Choosing a location leaves Explorer and recent folders unchanged.
Creation requires a location and name. Errors leave the window open for correction.
Cancelling returns focus to its invoking control.

When the Editor appends a name to a selected Host folder, only `/` separates
POSIX path components. A backslash belongs to the folder name, even at the end.
This also applies to [Save as](#save-as-775) and workflow output paths.
Drive and UNC paths accept both separators.

The window is titled **New document / 새 문서**; its accessible description explains
the `.md` suffix. All entries reuse Host/Core creation and the existing tab/focus protections;
no temporary untitled document, autosave, new semantic operation or CLI command is introduced.

The folder-tree hook owns the live opened list and the preference derived from it. User Open/Close
remembers the latest reduced list; if startup restoration is pending, writing waits until every
remembered path has been tried. Restoration alone leaves preferences unchanged, including paths
the Host no longer lists. A user Open/Close of the same Host-normalized path wins over a late
restoration response, so a closed folder stays closed. Successful explicit Open/Close always
remembers that browser tab's current list, including a same-path Open after another tab saved a
different list. Tree expansion and listing updates never write preferences. See
[Folder picker behavior](folder-picker-v1.md#behavior).

## Document navigation lists (#613)

The Outline panel retains an accessible heading. Its first visible row, aligned with the document tabs (#647), is a full-width
row that shares the document-tab height and offers Outline, Tables and Figures without counts (#700). The row
reuses the Visual/Source Button and segmented-control tokens, outside the title-strip drag region.
It works in both docked and overlay layouts, independently of native caption-button space.

The segments are keyboard-accessible tabs linked to their panels; only the selected list
mounts its items. Arrow Left/Right,
Home and End switch tabs; each list retains the outline's Arrow Up/Down, Home/End and
Enter/Space navigation. Empty lists have localized guidance. The chosen list is page-local
state, with no new preference or persistence.

Tables and figures show the existing Core-computed caption number and caption text;
captionless targets show only the number. Both reuse the outline's two-line clamp,
current-item styling, scroll tracking and Visual-view reveal path. Equations are excluded.
This is Editor navigation only: existing Core read-model projections and numbering suffice,
so no semantic operation, Core read-model extension or CLI command is added.

## Boundaries

No workspace, recursive filesystem scan, folder watch, filesystem-wide or multi-document content search, accounts, autosave, new block semantics, overlay framework or persistence architecture is introduced. The right-side Document panel hosts Outline, Tables and Figures navigation: no properties inspector, AI panel, References panel or generic panel/extension framework is introduced. Buttons enter through the Base UI `components/ui/button`. Feedback surfaces follow [P07](ui-patterns-v1.md#p07-입력-오류와-알림-센터).

Browser procedures and repeatable scratch preparation: [TEST_GUIDE](../test/TEST_GUIDE.md). Actual shell evidence: [#176 review](../reviews/editor-shell-176-2026-10-13.md); earlier visual evidence: [review record](editor-visual-refinement-v1-review.md).

## UI display language (#256)

Settings in Web, HTTP Host and Desktop offers `한국어` and `English`, always written in their own languages. An explicit `litzio.uiLanguage` preference wins; without a valid choice, a Korean first preferred browser/app language selects Korean and other languages select English. Both translations are bundled using i18next/react-i18next; there is no translation network request. If local preference storage fails, the current choice still applies and Settings explains that it may not persist.

Changes apply immediately to UI text, accessible names and the page `lang`. Menus support Korean and English search aliases regardless of display language. Operation IDs such as `saving` and `saved-pending` (also exposed by `data-operation`) are independent of translated status text. Translation cannot enable Save, switch documents or bypass work-loss protection.

Existing Admonition labels also update without a document edit. Block-handle accessible names translate the displayed block kind while preserving engine type IDs, and foreign-document tooltips translate their explanation while retaining the literal path.

The mounted editor, document, tabs, selection, history and unapplied property drafts survive language changes. Decorations are refreshed without a document transaction; NodeViews update their UI independently. Document text, labels, computed reference/caption notation and canonical Markdown do not change. No Core operation or CLI command is added: UI language is a local display preference, not a document semantic operation.

Application messages retain translation keys and parameters when stored. Save failures retain their submitted snapshot and are formatted at display time, so their location still refers to the failed submission. Core/Host/library diagnostic details retain their original text; the UI translates the surrounding context and phase-specific guidance without interpreting English reasons or duplicating validation rules. CLI diagnostics and OS-owned dialogs are outside this UI translation boundary.

Short input errors (#819) translate known Core label syntax messages at the shared `FieldError` display boundary. Label-property refusals use the existing structured `label-conflict`, `invalid-label` and `invalid-reference` codes to select Editor copy, including duplicate automatic heading IDs and labels that cannot name a reference target; no validation rule or Core/CLI diagnostic is changed. Unknown field errors retain their original detail. Citation-specific forms remain frozen under ADR-0008.

Verification and implementation scope are recorded in the [#256 plan](ui-language-256-plan.md).

## Local accent color (#559)

Settings offers the named presets in [Visual Language](editor-visual-language-v1.md#tokens-and-palette).
The accent control (#617) is one named radio group (Accent color / 포인트 색): seven
small circles form one row, without option boxes, check marks or individual visible
names. Each radio retains its translated accessible name and title tooltip. Only the
selected color name appears beside the row; an offset outer ring marks selection.
Tab enters the selected option; arrow keys move and select, with native radio state
and a visible keyboard focus ring. Swatches use the same theme-specific token values
as the actual accents. Storage failure retains the live choice and existing alert.
There is no free color picker. The choice applies immediately to interactions, selection
background/text, focus, primary actions, links/references and generated heading/Outline numbers.
Values and contrast
requirements belong to [Visual Language](editor-visual-language-v1.md#tokens-and-palette).

The existing browser/origin preference path stores only a preset ID in
`litzio.accentColor`, independent of documents and the Host. Vite, HTTP and Desktop
profiles/origins do not share it. Startup applies a valid stored choice before mounting
the first UI. Fallback and storage-failure behavior follow
[Visual Language — Adjustable values and preferences](editor-visual-language-v1.md#adjustable-values-and-preferences).
Changes preserve the mounted editor, tabs, content, selection, history and property drafts.
This display preference needs no Core operation or CLI command.

## Folder refresh (#494)

Each opened folder's More actions menu offers Refresh before Close folder. Refresh reuses the
one-level Host listing path for that root and its reachable, already loaded child listings,
including cached collapsed children. Never-loaded folders are not read. With at least one opened root, Command Center offers
**Refresh all folders** / **모든 폴더 새로고침** once. It calls the same handler for each opened root.
Refresh keeps section/child expansion, current document selection, tabs, editor state and preferences.
Removed entries disappear and new entries appear in the refreshed listings; existing Host errors
remain explicit and late responses retain the newest-request guard.

### Automatic folder refresh (#927)

External file/folder additions, deletions and renames update the reachable, already loaded
listings through the same refresh path. The Host uses recursive `fs.watch` with a 150ms debounce;
the visible browser checks a small change version every 2 seconds over the existing HTTP transport.
This avoids adding a persistent connection protocol. Watches are transient 15-second leases renewed
by checks; closing a root, hiding the page or disconnecting stops renewal and releases the watcher.
Unsupported or missed watch events are covered by refreshing every 60 seconds while visible and
on window focus/visibility return. Browser timings are adjustable together in `FOLDER_REFRESH`.

These checks include loaded folders that are now collapsed. Request bookkeeping and unchanged
listings do not trigger a tree render. Date sorting still checks metadata when names are unchanged,
since editing a file can change its position without changing the basic listing.

Only automatic folder listings use low fetch priority. Version checks keep the default priority
because they also carry screen signals. File open requests use their own poll ([File open](http-host-v1.md#file-open-2327)). Each window runs at most two
automatic listings at once across all roots. Expanding a folder, manual refresh and updates after
file operations bypass this limit.

Automatic refresh keeps cached rows mounted without loading indicators, errors interrupting the
user, disclosure changes, preference writes or focus/scroll commands. Surviving rows retain selection
and keyboard focus; open rename inputs and editor/tab state are untouched. Never-loaded folders stay
lazy, including collapsed folders. Manual refresh continues to expose Host errors. Open document
content stays mounted. #969 adds open-document byte revision checks to these same requests;
documents outside opened folders are checked only on window focus/visibility return.
[Plugin screen files](plugin-screens-v1.md#화면-파일-변경-관찰-2326) and screen signals keep their
own checks in both main and detached windows after the last folder closes. External-change
and Save-conflict notifications offer the existing explicit Reload (with unsaved-work confirmation)
and #655 comparison. Save-time 409 remains the final guard; no overwrite or automatic merge is offered.
Core and CLI parity do not
apply to this Editor display operation.

When Litzio creates a file/folder or creates/rolls back an image asset (paste/drop or Choose…),
its already loaded parent listings are refreshed through the same loader without expanding folders.
This includes the document directory when a new assets directory appears. Unloaded asset listings
remain lazy.

## Collapsible folder sections (#425)

An opened folder without remembered section collapse starts expanded. The chevron beside its name is a native compact ghost button,
with localized `Collapse folder <name>` / `Expand folder <name>` labels and tooltips, `aria-expanded`
and `aria-controls` naming that section's tree. Single-clicking the name also toggles the same section and remembered collapse state (#1125).
Right-click, root action buttons and the second click of a double-click do not toggle it.
Existing non-selectable folder-name text styling is unchanged.
The name adds no keyboard stop; the native disclosure retains Enter/Space.
The name remains the section/tree title and its
full path remains in `title`. The chevron points right when collapsed and down when expanded,
like subfolder chevrons. New document… (`+`) and More actions (`⋯`, New folder…, Open folder…, Refresh and Close folder)
remain visible and usable when the section is collapsed. Empty-folder help is hidden with the tree.
Tab order within a section is disclosure → New document… → More actions → the tree's single
retained keyboard stop when expanded. Enter/Space toggle; collapsed tree items are outside Tab and
the accessibility tree. Tree arrow/Home/End behavior is unchanged.
Across all opened trees, only the open file's row has the selected surface; if no tree shows that file, no row has it.
Activating a child folder only expands or collapses it, and keyboard focus adds only the inset ring.
A child folder's row keeps the hover surface while its context menu is open.
See [three opened folders](assets/explorer-one-highlight-2802/after-light.png) and [keyboard focus](assets/explorer-one-highlight-2802/after-focus.png).

Section visibility belongs to the existing folder-tree state. Collapsing neither lists
folders nor clears cached entries, child expansion, tree scroll or keyboard position. Relisting
the same root, switching tools/sidebar layout, and opening/closing other roots retain it. Closing
that root clears its collapse record, so a later Open starts expanded. Open of a root still in the
live list is a relist and preserves its section state. Reload and Desktop restart instead restore
remembered section collapse under the owner-approved
[ADR-0009 persistence amendment](../adr/0009-multiple-opened-folders.md#amendment-2026-10-25-remember-collapsed-folder-sections-425).

The origin-specific localStorage key `litzio.collapsedFolderSections` contains a JSON array of
Host-normalized root paths, in opened-folder order; for example `["/work/docs"]`. Only collapsed,
currently opened roots are written. Expanded roots, child-folder expansion and listings are not
stored. Vite, Desktop and HTTP origins do not share the preference. It grants no filesystem access:
the Host authorizes and lists every restored root before its remembered collapse is applied.

Restoration alone never writes either navigation preference. Missing/refused/unopened roots have
no live collapse state; stale stored records are pruned on the next explicit write, matching
#370's restoration-only boundary. User Open/Close, section toggle and navigation reveal write the
current reduced collapsed-root list. During startup those writes wait for all remembered roots
to settle, retaining pending roots and user changes. There is no last-written-value cache: each
explicit action writes even if this tab previously saved that same array and another tab has since
overwritten it. Tabs retain independent live views; the latest action writes its own current list,
without a storage-event synchronization service. Child listing/expansion alone never writes.
Unavailable storage leaves the live page usable without persistence.

Manual collapse is allowed even for the active document: its tree current background is hidden with
the tree, while the document tab and TopBar still identify it. Expanding restores the current background.
The existing reveal trigger is unchanged: changing the active document path (including selecting
an inactive tab/search result), creating a document, or creating a folder reveals it in every
containing opened root. Reveal now also expands those sections. Relisting an already-open root
may reveal child folders as before but respects the section's manual collapse. Selecting the
already-active document does not change its path and therefore does not undo manual collapse.
This follows the existing active-path reveal, rather than continuously forcing the current tree
visible on each render or listing response.

Reveal expansion is remembered, including when a containing section was already expanded locally:
the user's document navigation should survive restart and supersede another tab's older collapse.
Startup document/tab restoration is distinguished from explicit navigation: it may list/expand
the current document's child ancestors as before, but never expands a remembered collapsed section
or writes section preferences. Otherwise restoring the active document would erase the very
collapse being restored. Selecting the already-active document still changes no active path.

Command-center search still collects all reachable cached document listings regardless of section
or subfolder visibility (#400 / #384); searching never expands a section or makes Host requests.
Opening a different result uses the same reveal described above. No new search source, Core
semantic operation or CLI command is needed: this is interface navigation state.

Historical section decisions and captures: [Section persistence decision and verification](../reviews/editor-ux-shell-history-2026-11.md#section-persistence-decision-and-verification-2026-10-25) and [Section disclosure verification and captures](../reviews/editor-ux-shell-history-2026-11.md#section-disclosure-verification-and-captures).

## Sidebar Open folder entry (#385)

Open folder placement follows the [explorer layout](#sidebar-and-native-title-bar-582--605).
The picker, handler, add/relist behavior, preferences and command-center entry remain unchanged.

Historical sidebar captures and verification: [Sidebar entry capture evidence](../reviews/editor-ux-shell-history-2026-11.md#sidebar-entry-capture-evidence-385).

## Installed change history (#3096)

After an [update](desktop-distribution-v1.md#installed-version-changes-3096) the primary Desktop
window opens one read-only **Change history** task tab, subject to
[startup precedence](editing-session-save-v1.md#tab-navigation-memory-383). Settings → Updates
opens the same tab again, selecting it if already open. The button is disabled while a pending
operation such as Save prevents switching tasks. The tab has no file, Save action, editor session,
recent document, recovery record, closed-tab entry or persistent tab of its own.

The heading gives the installed version including any beta suffix. Both interface languages show
the prepared Korean Markdown offline. The tab numbers top-level change headings once, preserving
existing numbers, hanging wraps, subheadings and list nesting. It never fetches embedded resources.
**View full release notes** at the end opens that installed tag in a regular Litzio web tab.
The update check's **Release notes** action still targets the offered release or release list.

Korean Desktop examples with a simulated update and sample data

| Width | Change history | Settings → Updates |
| --- | --- | --- |
| 1440px | [Tab](assets/update-changes-3096/changes-1440.png) | [Actions](assets/update-changes-3096/settings-1440.png) |
| 640px, dark | [Headings](assets/update-changes-3096/changes-640.png) · [End](assets/update-changes-3096/end-640.png) | [Stacked rows](assets/update-changes-3096/settings-640.png) |
| 1920px | [Tab](assets/update-changes-3096/changes-1920.png) | [Actions](assets/update-changes-3096/settings-1920.png) |

## Start without a document (#174)

When startup leaves no open document tabs, the document column shows the start instead of an
editor. A Host response without a default document does not prevent the Editor from restoring tabs.
Explicit paths, tab memory, recovery and the Vite fallback follow the
[session startup contract](editing-session-save-v1.md#tab-navigation-memory-383).
It is the app's start, not a document (#298): it sits on the
canvas without the document paper. It offers New document… (primary) and Open folder…. Directly below these actions, a warning
section shows [unsaved work](editing-session-save-v1.md#switching-and-recovery) or a storage read failure.
A successful empty result leaves no section. The start uses up to ten [recent documents](editing-session-save-v1.md#최근-문서-2873) within the allowed roots.
If any have a save time, the greeting says Continue writing (with the visible user name when available).
A single card immediately below recovery, or directly below the greeting when there is no warning, shows the latest save by time, file name and folder.
The button shows the [saved section](editing-session-save-v1.md#마지막으로-고친-절-2874) with its number when recorded and title, or offers to open from the beginning. Only the section label truncates. The action stays visible, and the accessible name includes the full label. Hover or focus shows the full label and path.
After the usual open and recovery decision, the active editor reveals and focuses the unique matching heading as in Outline, expanding hidden ancestors. Missing or ambiguous matches start at the beginning. Switching away cancels the jump. An already detached document keeps its position when its window is focused.
The card has the same Remove from list action. Removal promotes the next latest save, if any.
Other recent documents excludes the card and keeps history order in multiple columns when space allows (#2875). Without a saved document, the ordinary greeting and Recent documents list appear without a card.
Each entry shows its file name, folder name and abbreviated path, and last save time or, if never saved, last open time.
Hover or keyboard focus reveals the full path and the Remove from list action. Removal affects only history. A removed document returns when opened or saved again, including when saved from another window where it was already open.
After keyboard removal, focus moves to the next document, or the previous one if the last entry was removed.
When the list empties, focus moves to the first recent folder, otherwise to the sample button or, if neither is available, New document.
Opening uses the usual document checks and recovery prompt. A failed open reports the reason and leaves the start and entry in place.
The list uses local history and the same allowed roots as recent folders, without checking files on startup.
When no documents are visible, [recent folders](assets/recent-documents-2875/after-folders.png) appear here if available (name, then full path).
The empty explorer and folder picker still offer recent folders. The sample follows when the Host offers one. Choosing a recent folder lists it in the sidebar like Open folder; the start stays until
a document is chosen in the sidebar. Choosing a folder never discards current edits or drafts;
choosing another file or New preserves existing sessions under the
[session protection contract](editing-session-save-v1.md#switching-and-recovery). Open sample document
opens the Host's writable sample for the current UI language through Open and its checks. One line describes the converter design note. Hovering or keyboard-focusing the sample button shows the same retention information as the notice on open. Desktop keeps edits across restarts and creates a new sample folder on version changes. The development Editor resets the sample on restart. The sample is opened only on request. Without a document the TopBar keeps its Find documents and commands action, with `No file opened` only as optional secondary information; Save, File actions and the views
stay unavailable. Document settings is absent; the TopBar local-width toggle remains available. No error is shown. With nothing to lose, the Desktop app's
update restart check allows the restart unless a document is opening. Closing the last document tab returns here while keeping the folder tree and preferences. Host start
information is retained, including localized sample paths supplied alongside a Desktop launch file
or the development fallback. HTTP offers allowed server folders, filters recent folders to
those roots and has no sample fallback. The start writes nothing and changes no document
semantics, so it has no CLI counterpart.

Continue writing with synthetic paths at [1440px](assets/continue-writing-2876/after-ko-1440-light.png),
[1920px](assets/continue-writing-2876/after-ko-1920-light.png) and [640px in dark mode](assets/continue-writing-2876/after-ko-640-dark.png).
[Recovery](assets/continue-writing-2876/extra-recovery.png) takes precedence. [Without a save](assets/continue-writing-2876/extra-none.png), all visible entries stay in the list.
The remove action occupies its own space beside the open action. Hover and keyboard focus use the same cues as recent folders.

## Folder files and image preview (#217)

Files lists every regular non-hidden file, including extensionless files; symlinks/junctions stay excluded.
Markdown retains existing document/native admission and tab behavior. Images use the image icon and
read-only preview description; other files use the generic file icon and show the editing-unavailable
description when they have no default plugin open action. Click and Enter/Space share the same dispatch.
Image preview and file information open a transient
shared Dialog, preserving the existing editor, selection, Undo, dirty work and property drafts.
File information shows the name and path. A rejected CSV shows the reading error in place of the editing-unavailable explanation. Image loading/failure stays
inside the dialog. Closing or Escape returns focus to the tree row if it still exists. The modal blocks Save shortcuts.
Removing the folder keeps a resolved preview, file information or plugin chooser open. Choosing a plugin
checks the file in its parent folder on the original connection and rechecks the selected action.
The image picker remains independent. HTML and HTM dispatch to [read-only HTML tabs](#read-only-html-tabs-2115). See the [Host preview contract](filesystem-host-boundary-v1.md#read-only-folder-preview-217).

### Plugin file actions (#2018)

[Windows File Explorer](desktop-distribution-v1.md#open-a-plugin-file-from-file-explorer-2940) can also request a specific
enabled default action. The primary window verifies the file and action, then uses the same file tab even outside the opened folders.

An Explorer file's context menu and the owning file tab group's **File actions** menu show matching
actions from enabled, trusted plugins. The file menu includes read-only PDF and time series viewer tabs when a plugin
contributes a matching action. Both menus use the declared label and icon and disambiguate duplicate
labels with the target screen title. Choosing an action opens the declared screen tab for that file or
activates the existing tab for the same screen and file. Each file tab keeps its
screen state when hidden or moved to the other group. File tabs show the filename and screen icon.
For additional screens, the tab also shows the screen title before the filename.

A click, Enter or Space first attempts the existing document, text, PDF or HTML tab path.
For [plain-text files](document-support-v1.md#text-files-in-the-editor-817) such as `.json` or `.log`,
matching plugin actions and readers stay available in the context menu.
For other files, matching default plugins are narrowed to the most specific matched extension (most dot-separated segments); for image files, only compound extensions (two or more segments, such as `.excalidraw.svg`) take precedence over the built-in read-only image preview.
One surviving default action opens directly, multiple surviving default actions open the **Choose a
plugin to open this file** dialog. Without a default action, images retain their preview and CSV uses a linked reader before the built-in [time series viewer](timeseries-viewer-v1.md). If built-in reading fails with `csv` or `time`, the reader chooser or file information shows the reason. Other files use the most specific matching enabled, trusted reader. A tie opens a chooser with reader titles and provider names. No match opens file information. The Explorer context menu offers **Time series viewer** for CSV and files with matching readers, including those with a default plugin action. This entry includes all matching readers. CSV also offers **Reading settings** before conversion. For a file with a default
plugin, **Read-only image preview** (for image files) or **File information** (for other files) is also available in the Explorer context menu. The second click of a
double-click never delivers the action again. The dialog lists the file name and the screen/action
buttons. When the user chooses a plugin, the Host [rechecks the exact file](filesystem-host-boundary-v1.md#linked-files-2662)
before handing it to the screen. Escape or Cancel returns focus to the Explorer row.

When default opening would otherwise report that the file cannot be edited, the Editor waits for
the [file action catalog](plugin-screens-v1.md#파일-동작으로-열기-2018) if the first list has not arrived or
`fileActionsState` is `loading`. Explorer omits that description and **File information** shows **Loading**
without **Browse official plugins**. Available actions, readers, built-in views and CSV errors do not wait.
When the list settles, the same request opens the matching default action or chooser. With no match,
the dialog shows the usual file information. An `unavailable` list does not keep the request waiting.
Closing the dialog, opening another file, changing the opened folders or losing the connection cancels the request.
See the 1440px [Korean light](assets/plugin-file-loading-2978/after-1440-ko-light.png),
[Korean dark](assets/plugin-file-loading-2978/after-1440-ko-dark.png) and
[English light](assets/plugin-file-loading-2978/after-1440-en-light.png) captures.

In the main window, if no plugin action supports the file and the Host has an official source, **File information**
offers **Browse official plugins**, which exits tab full screen if needed and reveals the official group in the [Plugins sidebar](#plugin-settings-2125).
[Light theme](assets/ux-2315/after-05-file-information-light.png) and
[dark theme](assets/ux-2315/after-05-file-information-dark.png).

See the [screen handoff contract](plugin-screens-v1.md#파일-동작으로-열기-2018).

The same plugin can open [two file tabs at 1440px](assets/plugin-file-tabs-2242/tabs-1440-light.png)
and show them in [split view](assets/plugin-file-tabs-2242/split-1440-light.png).
See also the [Korean dark split](assets/plugin-file-tabs-2242/split-1440-ko-dark.png),
the [1920×1080 split](assets/plugin-file-tabs-2242/split-1920-light.png), and
the [640px single group](assets/plugin-file-tabs-2242/tabs-640-ko-dark.png).

Reference captures at 1440px show the [Explorer menu](assets/plugin-file-actions-2018/explorer-1440-light.png),
[PDF tab menu](assets/plugin-file-actions-2018/pdf-tab-1440-light.png),
[choice dialog](assets/plugin-file-actions-2018/chooser-1440-light.png), and
[Korean dark choice dialog](assets/plugin-file-actions-2018/chooser-1440-ko-dark.png).
The minimum-width layout shows the [640px Korean dark PDF tab menu](assets/plugin-file-actions-2018/pdf-tab-640-ko-dark.png).

## Command center (#363)

The TopBar button leads with a search icon and `Find documents and commands` / `문서·명령 찾기` (#556). Its accessible name also names that action. The current document location/name is optional muted secondary information; the tab row already identifies the file. The full path remains in the secondary information's tooltip. Click or Ctrl/Cmd+/
opens a search dialog near the top center. Type `>` to list commands only.
Ctrl/Cmd+P and Ctrl/Cmd+Shift+P are no longer intercepted: browser printing retains its default behavior.
The shortcut uses the character with a guarded opaque-IME fallback, exact modifiers and no active IME composition; other modal dialogs
still block opening the center and Save behind them.
The main Desktop window also searches [saved web pages](#web-tabs-3032) for nonempty general queries.
The input searches opened tab names/paths, Markdown documents already listed in the sidebar,
Assistant conversation names and existing shell command names, including command aliases in Korean and English. It does not search document
contents. The bounded listing scope is defined below (#384); #363's no-index/no-scan boundary remains.
In command mode, searching for **나란히** finds **오른쪽에 열기**.
The placeholder explicitly names open tabs, loaded documents and commands in both languages (#556).
No-match guidance explains that unread subfolders contribute no documents until expanded, and
Refresh updates already loaded listings; it does not claim that Refresh recursively reads unopened folders.

Commands reuse Open folder, Save, Reload, Copy path, Read/Edit/Source, Outline, sidebar, document width
and app/document Settings handlers and their current availability, plus the history and read-only shortcut guide below (#471). Switching to an opened document reuses tab
activation: no document read/write, new editor state or implicit save. Pending operations retain the
same switching and document-action restrictions; unavailable results remain visibly disabled.
Without an open document, the center still offers folder/settings/view-layout commands.

**Switch Assistant** / **비서 전환** (#2345) opens the same dialog with only Assistant conversations.
Use Ctrl/Cmd+Shift+F7 or run the Switch Assistant command. The dedicated view lists every unarchived
conversation, and Enter opens the first result when no other row has been chosen. Arrow keys move
through the results and typing narrows them by conversation name. If the general center has a search
query, its Conversations group uses the same rows and opens the same panel. A blank general search omits conversations. The dedicated view shows the existing empty-result
surface with ‘No conversations yet.’ or ‘No matching conversations’.

[1920×1080 light](assets/assistant-switch-2345/1920-light.png) · [1440×900 dark](assets/assistant-switch-2345/1440-dark.png) · [Conversation name search](assets/assistant-switch-2345/1440-dark-search.png)

**Connect bibliography…** (#473, owner decision 2026-10-26) opens the same candidate Dialog as
the **Document settings** bibliography row (while a declaration is connected) and the connect
button in a visible References area.
It shares the document settings restrictions (no document, pending work, Source), without
requiring an editor caret. Selection stages the existing bibliography declaration edit; Save
applies it. See [bibliography connections](citations-v1.md#connect-and-disconnect-bibliography-files-438).

Base UI Combobox owns keyboard/pointer highlighting, selection and IME handling inside the shared
Dialog. A blank search shows up to five **Recent commands** / **최근 쓴 명령**, then all other
commands, with unavailable commands last. Only in tab full screen, **Open tabs** comes first
so the hidden tab row remains accessible. The status explains how to find documents by name.
Typing `>` alone shows recent and remaining commands without tabs. Neither list is truncated.
Choosing a command records only its ID in localStorage when the dialog closes. The five most
recent distinct IDs exclude paths, queries, documents, conversations and addresses. Missing or
unavailable commands are skipped in the recent group. Empty groups are omitted, and the center
works without history if storage is unavailable.

A query ranks groups by their best match. Ties prefer Documents, File, Conversations, Commands,
then Web page. An explicit HTTP(S) address puts the web action first. Documents and files that
need the path or description to match appear together last under **Folder name matches** /
**폴더 이름에만 있는 문서**. Search includes additional task tabs in full screen. Only the first
50 rows in display order appear. A divider separates groups. Same-name files and documents
expose their displayed path as an accessible description. Filtering highlights the first displayed match;
the first Down moves to the next available result, across group boundaries.
Hover moves the same active highlight, using selected surface/text without a marker and the shared control radius (#515); arrows continue from
that item. Enter runs the chosen item. The search input autofocuses on mount so typing immediately
after the opening shortcut goes to search, including before the Dialog's deferred initial focus.
Selecting a Visual document focuses its editor after tab activation and modal dismissal, preserving
its selection and allowing immediate typing; this applies to a newly opened or retained tab and
reselecting the active tab. A tab retained in read-only Source keeps that view and tab-button focus.
Escape/outside dismissal returns to the invoking control or editor without changing its
selection/history/property drafts.
A selected command closes the center before opening its target dialog; that dialog owns focus.
Outline and sidebar commands hand focus to their surviving toggle, including when the invoking
control was inside the panel being hidden. The Activity bar Explorer item stays visible for focus return.
Other dialogs retain their shortcuts, and Ctrl/Cmd+S cannot save behind the center.
No-match feedback and controls are translated with the existing UI language.

Korean 1440px captures: [file menu](assets/menu-groups-2199/file-menu-1440-ko-light.png),
[tab menu](assets/menu-groups-2199/tab-menu-1440-ko-light.png),
[blank search](assets/menu-groups-2199/center-1440-ko-light.png),
[settings search](assets/menu-groups-2199/search-1440-ko-light.png),
[full screen](assets/menu-groups-2199/fullscreen-1440-ko-light.png), and
[dark theme](assets/menu-groups-2199/center-1440-ko-dark.png).

This is Editor shell navigation and existing-history dispatch. It adds no semantic operation or CLI command;
Core and the existing file/session handlers remain authoritative. There is no command plugin system,
filesystem index or independent document-content implementation.

### Action and search scope (#556)

The owner-approved change prioritizes the search action and truthful loaded-list scope, with
label matches before detail-only matches. It preserves #554's 56rem / 48px single-row boundary,
160px minimum, centered button and #571's exact-name command selection helper. Secondary location
yields before the shortcut; only then may the action label ellipsize. This is shell presentation
and navigation, so Core semantics, CLI and Host APIs need no changes.

### History commands and keyboard shortcut guide (#471)

`Undo` / `되돌리기` and `Redo` / `다시 실행` act on the active Visual document's
existing Tiptap keyboard path, one invocation at a time. Undo gives Markdown input-rule reversal
precedence just like Ctrl/Cmd+Z: after `## ` converts a paragraph to a heading, it restores the
typed `## ` including the space and its caret. Otherwise Undo/Redo use the existing native history.
The command center and opaque-IME fallback share the same visible-key dispatch through the engine
keymaps; no second matcher, input-rule implementation or captured/replayed transaction is added.
The table-deletion notice retains its native Undo for the specific deletion, guarded by the exact
post-deletion document identity. Command-center Undo/Redo changes that identity and revokes the
table-deletion notice/action through the same transaction invalidation; it cannot revive a stale
notice action. Redo of a referenced table's deletion can still show the ordinary reference warning.
They remain visible but disabled without
an active Visual document, while busy, or when that history has no corresponding step.
They do not require an editor-origin opener: clicking the TopBar center can dispatch history.
After the center releases its modal focus, the command runs and synchronously focuses the
same editor. Other tabs' history and unapplied property forms are not separate history targets.
The Desktop close-tab row shows Ctrl+W on Windows. The Save, Undo and Redo rows show their shared platform labels (Ctrl+S/Z/Y, or ⌘S/Z/Y).
The guide also shows the existing Ctrl/Cmd+Shift+Z redo alternative.

`Keyboard shortcuts` / `키보드 단축키` opens a read-only shared Dialog after the center
closes. The guide is a curated list of useful Litzio editing shortcuts (#496), with short
English/Korean names and shared platform labels, rather than an inventory of every binding:

- General: Command center Ctrl/Cmd+/, Save Ctrl/Cmd+S, Find in document Ctrl/Cmd+F,
  Next / previous match F3/Shift+F3. The main window also shows Assistant Ctrl/Cmd+Shift+Y
  and Switch Assistant Ctrl/Cmd+Shift+F7.
- Editing: Undo Ctrl/Cmd+Z; Redo Ctrl/Cmd+Y and Ctrl/Cmd+Shift+Z; New block Enter;
  Edit selected Figure, Table, block Equation or inline math Enter (#557);
  Apply properties Ctrl+Enter on Windows/Linux or Cmd+Enter on macOS within a properties form (#576);
  Line break Shift+Enter (supported prose blocks, not headings);
  Tab/Shift+Tab increases/decreases heading level at a caret or indents/outdents a list item;
  Ctrl/Cmd+Shift+8, Ctrl/Cmd+Shift+7 and Ctrl/Cmd+Shift+9 toggle Bullet list / Numbered list / Checklist;
  Check or uncheck checklist item Ctrl/Cmd+Enter (#1893);
  Code block Ctrl/Cmd+Alt+C; Go to document end Ctrl/Cmd+End.
- Formatting: bold Ctrl/Cmd+B, italic Ctrl/Cmd+I, strikethrough Ctrl/Cmd+Shift+S,
  inline code Ctrl/Cmd+E, inline math Ctrl/Cmd+Shift+6, link Ctrl/Cmd+',
  subscript Ctrl/Cmd+, and superscript Ctrl/Cmd+.
- Tables: Next / previous cell Tab/Shift+Tab.

Keyboard-layout aliases, separate macOS-only variants, basic OS editing/navigation keys and
menu/dialog navigation are omitted from the guide. Their registered behavior is unchanged.

Labels use `shortcuts.ts`, also consumed by the existing shell matchers and formatting tooltips;
Tiptap retains ownership of its keymaps. Editor unit coverage checks every displayed binding
against enabled Core, Tiptap and application keymaps or the existing shell handlers, on Windows
and macOS. A focused presence check protects the curated commands above, without requiring every
registered binding, layout alias, item count or markup. Escape, outside dismissal or Close returns focus to the center's original opener
(editor when opened there, otherwise the invoking control). The shared dialog surface, compact
Close control, spacing, typography and viewport-bounded scroll are reused. The guide reuses the
existing wide Folder dialog width token. At 1280/1440px each entry has its name left and keys
right on one line; at 375px rows may wrap within the viewport without horizontal overflow.
It creates no document/history change and has no opening shortcut. These are Editor history,
focus and help interactions, so they introduce no Core operation or CLI command. Desktop Hangul
IME delivery of Ctrl+Y/Ctrl+Z reuses the guarded matcher integrated from [#481](https://github.com/litzio/litzio/pull/481).

Historical command-center captures and keyboard probes: [Command center verification](../reviews/editor-ux-shell-history-2026-11.md#command-center-verification-363) and [Command center keyboard verification](../reviews/editor-ux-shell-history-2026-11.md#command-center-keyboard-verification-386).

### Caret insertion commands (part of #439)

`Insert citation…` / `인용 삽입…` and `Insert cross-reference…` / `상호 참조 삽입…`
open the existing Citation and Reference forms at the retained Visual editor caret. They need
no slash or preceding whitespace, including directly after Korean text. Availability reuses
the slash menu's schema-backed inline caret eligibility and the existing session busy/view
restrictions. The center must be opened while editor content itself has focus; forms,
property controls (including their buttons), popovers, node-view controls and other shell
controls cannot use a retained body selection to insert. Code, Source and non-caret
selections cannot insert.
Known limitation ([#416](https://github.com/litzio/litzio/issues/416)): the engine may not yet have read a selection made within a few tens of milliseconds of the shortcut.
The center releases modal focus before opening the form. Escape returns to the same editor
caret without a document/history change; Apply uses the existing insertion function, returns
editor focus and creates one undo step. Outside dismissal retains the clicked control's focus.

Scope: reuse forms, semantic operations and inline eligibility; no new Core/CLI operation is
needed for this interface entry point. No shortcut or slash-trigger change is included.
Shortcut combinations remain an owner decision, so #439 stays open. Completion requires the
extended `citation-authoring` browser regression (Korean caret, Escape, Undo/Redo and actual
Save → Reload), Editor tests, typecheck/build, docs and diff checks.

Historical insertion regressions and focus-origin evidence: [Caret insertion verification](../reviews/editor-ux-shell-history-2026-11.md#caret-insertion-verification-439).

### Listed document search (#384)

The source is the in-memory listing cache reachable from the roots of **all currently opened sidebar
folders** ([ADR-0009](../adr/0009-multiple-opened-folders.md)). Starting at each root, follow folder
entries in the current parent listings and collect each reached listing's `document` entries,
regardless of expansion or sidebar visibility. A subfolder whose contents have never been listed
contributes no files. If a parent is relisted without a child folder, that disconnected child's
retained cache stops contributing immediately. Restoring the child entry makes its retained listing
reachable again, including while collapsed. Search does not change the sidebar's cache preservation
or expansion behavior. Closing a root removes its contribution. Candidate collection and path sorting
run only while the center is open and are memoized until the opened-folder trees change.
Search itself neither requests Host listings/document reads nor expands folders, recursively lists
the filesystem, builds an index or stores the search source in preferences.

Results use the Host-resolved path as identity: an opened tab replaces that file's listing result,
and overlapping opened roots yield one file result. Open Markdown tabs join Documents, other open files
(including plugin files) join File, and web tabs join Web page. Their details start with
**Open** / **열려 있음**. Listed files show Explorer and their full path.
Within each group, exact names come first (also ignoring a Markdown extension or a command's
trailing ellipsis), then name prefixes, all words in the name, all words including aliases,
then matches requiring details. Equal grades prefer open tabs and otherwise preserve input order,
including path order for listed files. Conversations match names only.
Case/width normalization, all-word matching across name/path/aliases and the `>` commands-only mode
remain. Only when the query finds nothing and every word is letters-only or contains Hangul, it is
retried by jamo with the same contains rule and grades: a letters-only word is read as Hangul typed on the
2-beolsik layout with a Korean IME left in English mode (`wjwkd` → 저장; Shift gives double consonants
and ㅒ/ㅖ; #1874), and a Hangul word is split into jamo so a syllable still being composed keeps its
results (`ㅈ` or `저자` → 저장; #1887). Results follow the text shown in the input during an IME
composition, without waiting for it to end, and keep the first result highlighted (#3056). Filtering always searches
**all** candidates before presentation.
For a nonempty search, the scrolling Combobox status shows the full match count, including zero. Above 50 it shows the visible
and total counts with guidance to type more to narrow the search, in Korean or English. Base UI's
always-mounted `Combobox.Status` supplies a polite, atomic live region, including its initial text
announcement handling. Base UI still owns highlight, arrows and Enter within the displayed matches;
there are no page controls. To reach a match outside the first 50, narrow the query: filtering still
searches the entire source. This explicit presentation limit replaces the earlier pagination decision
without changing source scope or shell action handlers.

As in Files, Markdown entries show their filenames and the standard file icon. Core determines
admission at Open. Images, other regular files and folders retain their sidebar entry points.

Selecting an unopened file closes the center before calling the same `openFolderDocument` handler
as the sidebar, including existing operation/continuation restrictions, retained dirty tabs and
property drafts, admission refusal and recovery flows. A successful open focuses the mounted Visual
editor; an admission/recovery dialog owns its focus. Opening a file may relist/reveal its folders
through the existing open path; those requests are not search-time discovery. Opened-tab selection
keeps #386's synchronous tab activation and Dialog final-focus behavior, including Source tabs.
This is Editor navigation, so no Core operation or CLI command is added.

Historical listed-search verification, measurements and result-limit decisions: [Listed document search verification](../reviews/editor-ux-shell-history-2026-11.md#listed-document-search-verification-384), [Listed search review follow-up](../reviews/editor-ux-shell-history-2026-11.md#listed-search-review-follow-up-384) and [Listed search result-limit follow-up](../reviews/editor-ux-shell-history-2026-11.md#listed-search-result-limit-follow-up-384).

### Open ordinary links (#725)

In main-window Desktop document tabs, the context menu on an ordinary HTTP(S) link in the
body or an endnote offers **Open in Litzio** / **Litzio에서 열기**. It opens a [web tab](#web-tabs-3032)
in the other group, creating it if needed. Like **Open to the right**, it is disabled when the
window cannot split. In Edit this action leads the block menu, separated from the other items.
In Read it is the only item. Shift+F10 and the Menu key work at the caret in Edit or on a
focused link in Read. Detached windows, comparisons, plugin document views and the browser
Editor omit the action. The normal activation gestures below are unchanged.

An ordinary click in Edit keeps editing. Ctrl/Cmd+single click on an ordinary
link mark opens an absolute http(s) URL with `window.open(url, "_blank", "noopener")` in Edit view.
In Read, comparisons and the plugin DocumentView, an ordinary single click, or Enter on a focused
link, opens it the same way (#3042), also inside an endnote (#3045). The editor's own page stays, so unsaved changes raise no question.
Modified and middle clicks, and other schemes such as `mailto:`, keep the browser's handling there.
The cursor is a pointer when the current click would open a link (Ctrl/Cmd in Edit, ordinary click in Read) and a text cursor otherwise.
The web Host opens a new tab; Desktop's existing `setWindowOpenHandler` sends it to the
system browser. Composition, selection drags and multi-clicks do not open links. In Edit, neither does
an endnote that is not being edited: its body cancels the browser's native navigation on click, with or
without Ctrl/Cmd, even when selecting the definition makes the editor's DOM read-only during the gesture.
The same gesture follows a `#fragment` in Edit, Read and the plugin DocumentView (#1956). Read and
DocumentView also follow fragments on ordinary click or keyboard activation. The editor
scrolls to the block and briefly shows the shared accent outline. Core resolves the target from
the live block order. A missing target leaves the scroll position alone and uses the existing
unresolved-reference message in the notification center.

In document tabs (#2218), the same gestures open Markdown relative file links in Edit and Read.
Read also supports keyboard activation. The editor decodes the path relative to the saved
document's directory and opens the file using the [Explorer defaults](#plugin-file-actions-2018),
including activation of an already open tab or screen. The destination's fragment is ignored.
Only activation requests the [exact file](filesystem-host-boundary-v1.md#linked-files-2662) from the Host.
Parent traversal (`..`) can reach outside favorites, including from a standalone or detached tab.
An unavailable or refused file or a document without a saved path is reported in the notification center.

In plugin DocumentView and LinkedDocumentView and in visual comparisons (#3048), relative
file links in the body and endnotes keep the text cursor. A click, including Ctrl/Cmd+click,
leaves the view in place without opening a file or prompting about unsaved changes.
Middle clicks keep the browser's handling.

In Read, including plugin document views and visual comparisons (#3051), links whose
href starts with `/` or `\` (including `//host/path` and `\\host\path`) keep the text cursor
in the body and endnotes. Clicking with or without modifiers or pressing Enter on the
focused link leaves the view in place without opening a file or prompting about unsaved
changes. Middle clicks keep the browser's handling.

The Link form's keyboard-accessible **Open / 열기** uses the current URL draft for http(s), a
resolved fragment, or a relative file link in a document tab. Unsupported URLs disable Open with a tooltip. **Choose document target / 문서 안
대상 고르기** expands a search input and the same candidate rows, names and search rules as slash
reference insertion. The picker includes unlabeled headings when browsing. A choice fills the URL
with `#label`. Applying a choice for an unlabeled heading inserts its `sec-<slug>` target in the same
Undo step as the link. The URL can also be entered directly.
The picker rejects a choice if Core resolves its fragment to a different block, including after a provisional label is inserted for an unlabeled heading.

[Target picker, 1440](assets/in-document-links-1956/picker-1440.png) ·
[After following a link, 1440](assets/in-document-links-1956/jump-1440.png) ·
[Korean dark, 1440](assets/in-document-links-1956/picker-ko-dark-1440.png) ·
[Korean dark, 640](assets/in-document-links-1956/picker-ko-dark-640.png) ·
[Target picker, 1920 × 1080](assets/in-document-links-1956/picker-1920.png)

### Relative image link previews (#731)

An ordinary Markdown link to a document-relative PNG, JPG/JPEG, GIF, WebP or SVG
shows an image preview on pointer hover throughout the Visual document, including
read-only endnote definitions. Keyboard reading follows the existing editor selection:
an empty text selection inside an image-link mark shows its preview while the editor
has focus. Moving the caret outside the link, selecting a range, editing or composition
closes it. Links retain ordinary StarterKit rendering and editing: no extra Tab stop,
anchor-element focus or Enter/Tab interception. Click placement, double-click word
selection, drag selection, Korean composition, link authoring and Undo stay unchanged.
Previews use the [Figure media boundary](filesystem-host-boundary-v1.md#relative-assets) for the saved document in either window, independent of favorites. Missing or undecodable images show **Image not found /
이미지를 찾을 수 없음**. Absolute paths, fragments, http(s) destinations and other
schemes have no preview; hover/focus never requests a remote image. Click behavior
remains the [ordinary-link contract](#open-ordinary-links-725).

The display-only overlay reuses the editor overlay surface, border, typography and
shadow, with 8px padding, a 320px width cap and 240px image-height cap (adjustable
tokens). It fits the owning split group's viewport through `useOverlayBounds`,
follows document scrolling, and closes when its anchor scrolls out of view. Escape,
pointer exit, blur, pointer down, editing and composition dismiss it. It is pointer
transparent and never moves focus, changes selection or writes document content.
No new syntax, Core operation, CLI command or Host API is introduced. Image rename
retargeting, printing/export and remote images are outside this feature.

### Endnote and citation reading previews (#752)

Body endnote references show their current definition on hover; citation chips show the matching
bibliography entries in key order, using the same formatted parts and readiness as References.
Missing definitions, missing keys and unchecked bibliography retain the existing status messages.
These previews replace the chips' native title tooltips. Endnote previews show the definition without
a visible navigation hint (#773); the resolved original chip exposes a link role and retains its
accessible name describing navigation. Endnote click still reveals its definition;
citation click/selection and its explicit Edit button keep their existing behavior.

The same `ReadingPreview` observer handles image links and both chip kinds. A focused editor's
collapsed text caret touching either side of a chip, or native atomic selection of that chip, shows
the same content. There are no added Tab stops, focus transfers, selection changes or transactions.
Typing, document updates and composition close the preview until a subsequent reading gesture;
range selection, Escape, blur, pointer down/exit and scrolling the anchor out of view also close it.
Existing editor keyboard, pointer and IME handling owns all input and selection.

Endnote inline content uses schema mark serialization and existing math/reference/citation display
calculations, without an editor instance or editable NodeViews. Image links keep their formatted
link text in this static preview; their original definition still supports #731 image hover.
Preview links are display-only spans, so there are no focusable or editable descendants.
Both kinds share #731's pointer-transparent surface, spacing, `useOverlayBounds`, split-group
viewport fitting and adjustable reading width/height tokens (20rem / 15rem). Longer content is
clipped to the preview cap; the original definition or References list remains the full reading
surface. No Core operation, CLI command, saved syntax or Host API is added because this is
Editor-only presentation.

`reference-preview` covers hover without state changes, both caret sides/native atom selection,
range dismissal, existing endnote navigation, real citation-click typing/Undo, text-caret Korean
composition, rich static content, unresolved states, list/table chips, scroll dismissal and
1440/640px split bounds. `image-link-preview`, `citations`, `footnotes`, `citation-authoring`,
`layout-rules` and `quiet-document` retain their interface regressions. CDP composition is not
a manual native Windows IME/candidate-window check.

### In-document target previews (#1958)

A `#fragment` link and a resolved `{numref}`, `{ref}` or `{eq}` chip show their target block in the
same `ReadingPreview` card, in Edit, Read and the plugin DocumentView. A table shows the table and
its caption, a figure its image and caption, an equation its rendered formula and number. A
heading shows itself and the following blocks up to the next heading, without the next heading's
`(label)=` target or the trailing endnote definitions. Links resolve by #1956's Core fragment
lookup and chips by the targets their own display uses. A link to the block that contains it
also shows the card. Missing targets show no card. Unresolved chips keep their dashed display and
title tooltip, and resolved chips no longer have a native title tooltip. External http(s) links,
other documents and image links keep their existing behavior, and nothing is requested remotely.

Hover, caret reading (a collapsed caret inside the link or beside the chip, or chip atom selection),
dismissal, placement, the 20rem width and the 15rem height cap are those of #752. The card copies
the block as the document already renders it, at document type scale. It removes hover
metadata, object tools, draft status, controls, ids, test ids, selection and editability attributes.
Links become the endnote preview's display-only link text. There is no editor
instance, NodeView, focusable descendant, transaction or document write. A table is never
narrowed below its document layout: it takes its content width up to the document column and is
cut from its top-left. Content beyond the cap fades out at the bottom and/or right edge
(`--size-overflow-fade`, as for wide tables and formulas). Copying uses the already rendered
NodeViews, so numbers, captions, math and images need no second renderer. Target lookups are
cached per engine document. A heading section copies only until the card is full (at most 40
blocks). No Core operation, CLI command, saved syntax or Host API is added.

`reference-preview` checks table, figure, equation and section content from links and chips,
read-only/no-focus copies, unchanged editor state, top-left clipping with the fade, missing
targets, caret reading, and Read view. `plugin-screen-code` checks a DocumentView link preview.
Table/footnote or NOTE paragraphs after a target are not included.

[Table, 1440](assets/in-document-target-previews-1958/table-1440.png) ·
[Figure, 1440](assets/in-document-target-previews-1958/figure-1440.png) ·
[Equation, 1440](assets/in-document-target-previews-1958/equation-1440.png) ·
[Section, 1440](assets/in-document-target-previews-1958/section-1440.png) ·
[Clipped long table, 1440](assets/in-document-target-previews-1958/long-table-1440.png) ·
[Korean dark, 1440](assets/in-document-target-previews-1958/long-table-ko-dark-1440.png) ·
[Section, 1920 × 1080](assets/in-document-target-previews-1958/section-1920.png)

### Shortcut contract (#381)

Undo/Redo from nonediting shell focus targets only the active Visual document (#772),
using the existing editor keymap and focus/selection policy. Editable fields and open
modal/Settings surfaces keep their own keys; Source/comparison/read-only tabs, busy
sessions and composition do not dispatch document history. The authoritative boundaries
are in [Shared history](document-editing-v1.md#shared-history-and-editing-boundaries).

The [shared shortcut definitions](../../apps/editor/src/shortcuts.ts) own characters, IME fallback keys, modifiers,
platform labels and `aria-keyshortcuts`. TopBar, selection toolbar, shortcut guide and command-center
items consume those definitions. Existing Bold/Italic tooltip notation is retained. Outline still has no shortcut.
The link shortcut runs in ProseMirror's existing `handleKeyDown` path only for a supported text
selection, uses the same link draft/form as the toolbar, and retains link-range expansion, URL
validation, Apply/Remove, Escape and blur dismissal. Apply/Remove/Escape return focus synchronously
through ProseMirror, so a previous form cannot later blur a newly opened link form. It does nothing behind a modal or during IME
composition. No Core operation or CLI counterpart is needed for this focus/selection interaction.

Selection follows [#378](https://github.com/litzio/litzio/issues/378). The two-key bindings are
**Ctrl/Cmd+/** (slash character) for the center and **Ctrl/Cmd+'** (apostrophe character)
for links. Neither uses Alt/AltGr or Shift.
Ctrl/Cmd+P and Ctrl/Cmd+Shift+P remain unhandled so browser printing is preserved.
Ctrl/Cmd+Shift+F7 opens the conversation-only mode through the command center's window handler
and shares its modal and IME guards. The binding and its guide entry are available only in windows with Assistant.

Shortcut reference lists: [Chrome](https://support.google.com/chrome/answer/157179?hl=en),
[Edge](https://support.microsoft.com/en-us/edge/keyboard-shortcuts-in-microsoft-edge),
[Windows](https://support.microsoft.com/en-gb/accessibility/windows/keyboard-shortcuts-in-windows) and
[macOS](https://support.apple.com/en-us/102650) lists.
The selected bindings have no listed browser or global system default. Apple's Cmd+/ toggles the
status bar in Finder only; it does not apply when Chrome/Edge has focus. The
[Microsoft Korean layout](https://learn.microsoft.com/en-us/globalization/keyboards/kbdkor.html)
includes unshifted slash (after period) and apostrophe (after semicolon, before Enter).
Literal `event.key` must be `/` or `'`. A different character at the same position is not a shortcut;
full-width punctuation is a different character too. Only `Process` or `Unidentified` may fall back
to `event.code` (`Slash` / `Quote`), and active composition is still ignored.
Left Ctrl is recommended on Korean layouts where right Ctrl is Hanja conversion. No input-source
switching shortcut is claimed. No Core or CLI semantics change.

Historical shortcut candidates, delivery probes and captures: [Earlier two-key candidate audit](../reviews/editor-ux-shell-history-2026-11.md#earlier-two-key-candidate-audit-381-historical-physical-only-implementation) and [Earlier three-modifier verification and captures](../reviews/editor-ux-shell-history-2026-11.md#earlier-three-modifier-verification-and-captures-381-historical).

#### Keyboard-layout safety (#381 review follow-up)

Browser accelerators are also checked conservatively: `keyCode` must be the definition's unshifted
punctuation virtual key (191 for `/`, 222 for `'`), unspecified (0), or IME Process (229).
Other native mappings are passed through, even if an IME reports an opaque key or the visible
character matches. This is necessary because French AZERTY apostrophe uses digit 4: character-only
matching would compete with Ctrl+4. A German `Process`/`Unidentified` event with VK_MINUS (189)
must likewise retain browser zoom. Chromium derives browser accelerators from the
[Windows virtual key](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/ui/content_accelerators/accelerator_util.cc),
not just the DOM character. The numeric guard deliberately uses the legacy field for this supported
Chromium boundary; [Windows virtual-key definitions](https://learn.microsoft.com/en-us/windows/win32/inputdev/virtual-key-codes)
identify those values. Unknown native mappings fail closed rather than claiming cross-layout support.

Shift remains disallowed. We do not introduce Ctrl/Cmd+Shift+7 or any other layout-dependent alias:
the displayed two-key bindings must not grow an unverified browser/OS accelerator. Layouts requiring
Shift, AltGr, or a reserved virtual key use the existing Command center / Link buttons instead.
The tooltip, ARIA and command-item definitions remain unchanged and denote characters, not universal
physical positions. Depending on the layout, the character can be on another key; not every layout
has a usable unshifted, unreserved keyboard combination. No automatic remapping is claimed.

Official layouts: [US](https://learn.microsoft.com/en-us/globalization/keyboards/kbdus),
[Korean](https://learn.microsoft.com/en-us/globalization/keyboards/kbdkor),
[German](https://learn.microsoft.com/en-us/globalization/keyboards/kbdgr),
[French legacy AZERTY](https://learn.microsoft.com/en-us/globalization/keyboards/kbdfr).

| Layout / event | Center | Link | Browser behavior |
| --- | --- | --- | --- |
| US, Korean literal `/` / `'`, VK 191 / 222 | Opens | Opens | No listed default replaced |
| Korean opaque `Process` / `Unidentified`, Slash / Quote, VK 229 / 0 / matching punctuation | Opens | Opens | Composition still ignored; other physical codes passed through |
| German Slash-position `-`, VK 189; Quote-position `ä` | Does not open | Does not open | Ctrl+- zoom preserved |
| German Shift+7 `/`; Shift+Backslash `'` | Does not open | Does not open | Shift aliases deliberately unavailable; use buttons |
| French Slash-position `!`; Quote-position `ù` | Does not open | Does not open | Different characters passed through |
| French Shift+Period `/`; digit-4 apostrophe | Does not open | Does not open | Ctrl+4 tab switch preserved; use buttons |
| Opaque key masking VK_MINUS / VK_4 | Does not open | Does not open | Browser zoom / tab switch preserved |

Historical layout-specific failures and browser probes: [Shortcut layout verification](../reviews/editor-ux-shell-history-2026-11.md#shortcut-layout-verification-381).

## Find in document (#1982)

Ctrl/Cmd+F, or **Find in document** in the Command center, opens a small find bar while focus is
inside a Read or Edit document tab or a plugin screen's document view (`ui.DocumentView`,
`ui.LinkedDocumentView`). The bar floats over the top-right corner of that scroll area, past its
scrollbar, and does not move the document. Ctrl/Cmd+F in the bar selects its text; a non-empty
single-line selection in the document becomes the search text. In Source, text-mode tabs and
everywhere outside those areas Ctrl/Cmd+F keeps the browser's own Find (Desktop has none).
[Web tabs](#web-tabs-3032) have their own find row.

[prosemirror-search](https://github.com/ProseMirror/prosemirror-search) finds literal text in each
document text block: paragraphs, headings, list items, table cells, captions, table notes, quotes,
callouts, endnote definitions and code blocks. A match can span formatting changes in a block.
Inline atoms and hard breaks interrupt matches. Generated numbers and equation source are excluded.
Case is ignored until **Match case** is on, using Unicode case matching on the original offsets.

Matches are view decorations and the current match is the editor selection: finding changes no
document content, dirty state, Undo history, save edit or recovery snapshot. The count shows
`current / total`, or `0` in `--id-color-danger` with an invalid field when nothing matches. Enter and F3 go to the next
match, Shift+Enter and Shift+F3 to the previous one, wrapping at the document ends, as do the
previous/next buttons. A changed search text starts at the selection, so typing continues from the
current match. A match outside the view, or under the bar, scrolls near the middle of the view.
Esc or Close removes the highlights, leaves the caret at the start of the last current match and
returns focus to the document. Each editor keeps its own find state, including across view switches.

IME composition updates the results without taking focus from the field. When one search takes over
50 ms (a document of thousands of blocks), typing waits for a 250 ms pause before searching again;
the field still shows each key at once, and Enter/F3 search first. Other matches use
`--id-color-surface-warning` with a `--id-color-warning` outline and the current match a
`--id-color-warning` face with `--id-color-paper` text, apart from the accent selection, the blue
links and references and the text colors in both themes.

In Edit, **Replace in document** on the find bar or Ctrl/Cmd+H opens the replacement row.
The current match comes from the same left-to-right, non-overlapping ranges used for highlighting.
**Replace** changes the current match and moves to the first remaining match after the inserted
text, wrapping to the first remaining match at the end of the document. Only the original matches
remain in that pass. Changing the query or making a separate document edit starts a new pass.
**Replace all** takes the currently highlighted ranges
from left to right, applies them in one history event and reports how many actually changed.
While the Save preview runs, **Replace all** is busy and the find bar shows **Replacing…** with the shared progress status. Search and replacement controls wait for the result.
Replacing matches across many table cells can take several seconds (3,151 ms for a 200-cell table on Windows, including Editor transaction and Save preview computation).
An empty replacement deletes the match. The new text inherits only marks shared by the entire
match. The Host runs the existing Save preview validation on the proposed edit before it applies.
If the editor changes during validation or any replacement would break the document structure,
the command leaves the draft unchanged. Complex table cells keep their grid, spans and block
structure. Editable plugin document views use their existing content-only guards and Save behavior.
Read views offer Find. [CLI replace-text --all](filesystem-host-boundary-v1.md#cli-text-replacement-2039)
uses the same replacement rules on a saved file.

Captures (synthetic document, persistent Chrome): [before · 1440 light](assets/document-find-1982/before-1440-light.png) ·
[1440 light](assets/document-find-1982/after-1440-light.png) · [1920×1080 light](assets/document-find-1982/after-1920-light.png) ·
[1440 dark, Korean](assets/document-find-1982/after-1440-dark-ko.png) · [640 light](assets/document-find-1982/after-640-light.png) ·
[640 dark, Korean](assets/document-find-1982/after-640-dark-ko.png) · [no match](assets/document-find-1982/no-results-1440-light.png) ·
[table cell](assets/document-find-1982/table-cell-1440-light.png) · [plugin document view](assets/document-find-1982/document-view-1440-light.png).

Replacement row captures: [1440 light](assets/document-replace-2039/replace-light-1440.png) ·
[1440 dark](assets/document-replace-2039/replace-dark-1440.png) ·
[1920 light](assets/document-replace-2039/replace-light-1920.png) ·
[1920 dark](assets/document-replace-2039/replace-dark-1920.png).

Save preview in progress: [1440 light](assets/document-replace-2039/replace-busy-light-1440.png) ·
[1440 dark](assets/document-replace-2039/replace-busy-dark-1440.png) ·
[1920 light](assets/document-replace-2039/replace-busy-light-1920.png) ·
[1920 dark](assets/document-replace-2039/replace-busy-dark-1920.png).

## Highlight sets (#2020)

A highlight set is a named list of words, each assigned one of eight palette colors
([palette](editor-visual-language-v1.md#tokens-and-palette)); there is no free color picker, regular
expression or per-word style. An English entry consists of one or more words (a letter, then letters,
digits, apostrophes or hyphens) joined by ASCII spaces. It matches on word boundaries in any case,
with one or more ASCII spaces between words. It does not cross tabs, rendered line breaks or block
boundaries. For example, `shall` finds `SHALL` and `shall-like`, while `shall not` finds `SHALL  NOT`
and `Shall not`. Neither finds a match inside `Marshall nothing`. English entries of the same spelling
after lowercasing and collapsing spaces share one color. Other entries, including Korean, match
letter for letter. A longer entry takes precedence where two entries start at the same position.
Text blocks are matched across formatting marks; inline math, references
and citations interrupt a match, and code blocks keep their syntax colors.

Highlights are view decorations like [Find](#find-in-document-1982): they change no document content, dirty
state, Undo history, save edit or recovery snapshot, and are not part of copied content, printing or anything
sent to the assistant. They show in a document tab's Read and Edit views, plugin document views
(`ui.DocumentView`, `ui.LinkedDocumentView`) and comparisons, each resolving the set by its document path; Source,
text-mode tabs show none. A current Find match keeps its own face over a highlighted word.

PDF tabs use the same matching rules and resolve the set by PDF path, with the containing folder's default as a fallback.
Matches stay inside one pdf.js text fragment and never span fragments or lines.
The PDF viewer paints translucent backgrounds from the light palette on white PDF paper in both themes. Text selection, copied text and file bytes stay intact.
Pages reflect changes to the set as soon as the choice changes or their text layer renders.
PDF captures use a synthetic fixture ([1440 light](assets/pdf-highlights-2230/pdf-1440-light.png),
[1440 dark, all eight colors](assets/pdf-highlights-2230/pdf-1440-dark.png),
[tab row menu](assets/pdf-highlights-2230/pdf-menu-1440-dark.png),
[640 Korean dark](assets/pdf-highlights-2230/pdf-640-dark-ko.png)).

The document or PDF tab row's highlighter button chooses the file's set. While a set is on, the button shows
up to three of its colors and its name; at widths up to 1024px it keeps the icon and colors. Its tooltip and
accessible name give the set and whether it comes from the folder default. The menu lists the sets (radio, with
their colors and a Folder default hint), Off, a **Use folder default** action when an explicit choice
overrides a default, then the **Default for this folder** checkbox and **Manage sets…**,
which opens Settings → Highlight sets. The Command Center offers `Highlight set: {name}` for each set (with
Current), Turn off highlights and Manage highlight sets.

In Edit, including a plugin document view's content editing, the selection toolbar's **Highlight** button puts a
one-line selection into the document's current set: its Popover names the word and set, offers the palette as
radios (choosing applies at once) and, for a word already in the set, Remove highlight. The Popover belongs to the
toolbar, so the selection and toolbar stay while a color is chosen; without a current set or a one-line selection
it says so. A secondary click, or Shift+F10 with the caret, on a highlighted word leads the
[body block menu](#body-block-context-menu-223) with a Highlight group: **Change color of “word”** opens the palette
as a second menu with the current color checked, and **Remove “word” from highlights**. Read views, plugin document
views without content editing and comparisons only show highlights; their context menus are unchanged.

A document's own choice, Off included, wins over the default of the folder directly containing it.
Subfolders do not inherit it. Sets, explicit choices and folder defaults live in one UTF-8
`highlight-sets.json` in the Host data directory. Windows on the same Host share them. Choices use
canonical document paths and follow a successful Litzio rename. If moving the choice fails, Litzio
reports the successful file rename and warns that its highlight choice could not move. A renamed
folder's default stays with the old path. Removing a set clears choices and defaults referring to it.
The file is committed once per operation, with in-process serialization and revision checks before
replacement. Corrupt data is preserved and reported. Separate processes pointing at the same data
directory can still race between the revision check and replacement ([#1933](https://github.com/litzio/litzio/issues/1933)).

Settings → Highlight sets creates, renames and deletes (with confirmation) sets and adds words with
a color, changes a word's color through a swatch Popover, and removes words. After a successful Host
write, the current window updates immediately. Changes to a set or a path choice use the revision
displayed by the control. Rename uses the revision captured when editing begins. On conflict the window
reports the change and reads the latest settings while retaining input that is still open. A subsequent
explicit save can use the latest revision. The revision covers the whole file, so unrelated changes
can also conflict and require a retry.
Other visible windows re-read on a two-second interval,
and on connection, focus and return to visibility. An unchanged read keeps existing decoration state.
The settings screen reports Host failures. A write whose result could not be confirmed is re-read, so
the user can check the result before retrying.

When this browser profile and origin still have definitions under `litzio.highlightSets.v1`, Settings
offers **Import existing sets from this device**. It copies set definitions to the current Host with
new IDs. It leaves the original preference and its remembered paths in that profile. Profiles and
origins that cannot see the existing preference cannot offer the import.

**Export set** downloads the set definition as UTF-8 JSON. **Import set from file** reads that
format. **Add from built-in presets** offers **English standards** (영문 표준 문서), the bundled
read-only set for English standards. It covers obligations and prohibitions (red), recommendations
(amber), permissions (blue), and notes and informative text (gray). Where matches overlap,
`shall not` takes precedence over `shall`. Imports create editable copies with fresh IDs and use
` (2)`, ` (3)` and so on when a name is already used. The exchange format is
`{name, words: [{text, color}]}`. It contains only the name and words with palette colors.
The same Host validation as set creation applies to every imported word before the copy is saved.
Each rejected file selection gives its reason in the window notification center, including when
the user dismisses the first failure and selects the same oversized file again.

The common Host work runs through `/api/highlight-sets`. Browser refreshes use `GET` for the current
Host snapshot and can pass open document paths to resolve path aliases. Both read and write snapshots
include choices only for the requested canonical documents and their immediate folder defaults.
Without requested paths they include the set definitions and revision.
`POST` reads settings for an optional document or folder, or performs a mutation. Paths are absolute
Host paths within the Host's Roots where configured. The operation writes only Host settings.
A mutation returns its outcome, changed flag, before/after values and result revision. Deletion reports
the counts of cleared document choices and folder defaults. Create can
store words and apply the set to a document in one commit. Updates add, recolor or remove multiple
words. The optional revision condition guards writes, and deletion requires it. The Host also
serves preset listings and individual exchange definitions and returns the imported set in a write
receipt. The CLI exposes these operations under `litzio highlight-sets --help`. Each option may appear only once. The CLI rejects duplicates before contacting the Host. Host file choices and CLI `highlight-sets apply` accept existing `.md` and `.pdf` files. CLI failures exit nonzero. A dispatched
write with a lost response is reported as uncertain and never automatically run again.

A full rescan happens when a set or choice changes; an edit rescans only the text blocks it touched. With 5,000
blocks and about 34,000 highlights a full rescan takes about 10–35 ms and an edit under 1 ms (node). In Chrome,
turning a set on or off in such a document redraws its blocks in one frame of about 1.2 s.
`pnpm browser:test highlight-sets` covers the entry points, persistence across reload, Read/Source, copy, the
640px row, the selection toolbar, the word's context menu, the comparison before saving and
updates from another Host caller. The plugin screen browser scenario covers updates in an open
document view. `highlight-sets.test.ts` covers matching, the per-block rescan, unchanged snapshots
and the Host store.

Captures (synthetic document, persistent Chrome): [1440 light](assets/highlight-sets-2020/document-1440-light.png) ·
[menu · 1440 light](assets/highlight-sets-2020/menu-1440-light.png) · [Settings · 1440 light](assets/highlight-sets-2020/settings-1440-light.png) ·
[1440 dark](assets/highlight-sets-2020/document-1440-dark.png) · [menu · 1440 dark](assets/highlight-sets-2020/menu-1440-dark.png) ·
[Settings · 1440 dark](assets/highlight-sets-2020/settings-1440-dark.png) · [1920×1080 dark](assets/highlight-sets-2020/document-1920-dark.png) ·
[640 dark, Korean](assets/highlight-sets-2020/document-640-dark-ko.png) · [menu · 640 dark, Korean](assets/highlight-sets-2020/menu-640-dark-ko.png) ·
[selection toolbar](assets/highlight-sets-2020/toolbar-1440-light.png) · [word menu](assets/highlight-sets-2020/word-menu-1440-light.png) ·
[comparison](assets/highlight-sets-2020/compare-1440-light.png) · [plugin document view](assets/highlight-sets-2020/plugin-view-1440-light.png).
[Device import · 1440 light](assets/highlight-sets-2020/import-1440-light.png) ·
[Device import · 1920×1080 light](assets/highlight-sets-2020/import-1920-light.png) ·
[Settings · 1920×1080 dark](assets/highlight-sets-2020/settings-1920-dark.png) ·
[Use folder default · 1440 light](assets/highlight-sets-2020/folder-default-1440-light.png).
[File import and presets · 1440 light](assets/highlight-sets-2020/presets-1440-light.png) ·
[File import and presets · 1440 dark](assets/highlight-sets-2020/presets-1440-dark.png).

## Writing interactions

- The [document title](document-editing-v1.md#document-title-255) is a plain frontmatter string edited above the body. Empty/absent values show an empty input with Add a title placeholder. Every H1–H6 is a body section with ordinary movement, conversion and reference controls; no title is inferred from body position (#722).
- Hover or keyboard focus reveals the current block's `+` and drag/action handle. Pointer travel into tools preserves them; hover does not change document state. On devices without hover, tools remain visible. A single empty editable paragraph is the starting-state exception: its `+` is always visible, its drag handle hidden, and a non-persistent hint says `Start writing, or type / to add a block.` Typing hides the hint; undo restores it. Clicking the paper below the content continues writing through the existing editor operation.
- `+` and `/` share supported insert commands, grouped by dividers with an icon and, as a key chip, the Markdown shortcut that makes the same block: Text (Paragraph, Heading 1–6, including without a search query; #575), Lists, Blocks (Note, Tip, Important, Warning, Danger, Quote, Divider), Technical (Code block, Equation, Figure, Table); slash also offers Endnote ([Endnotes](footnotes-v1.md)) and actual Equation/Figure/Table targets and section references. H1 is a body insert choice; the separate title input writes frontmatter (#722). The block menu groups conversions, table, section and block actions the same way. Slash keeps editor focus. Gutter-opened menus focus their first item. The command center has inline citation/reference insertion, but no heading insertion items.
- Insert search matches the start of English and Korean names. Only when a letters-only query finds no insert command, it is read as Hangul typed on the 2-beolsik layout with a Korean IME left in English mode and matched by jamo against the start of the names (`/vy` → Table, `/tntl`, 수식 partly typed, → Equation; Shift gives double consonants and ㅒ/ㅖ; #1874). A Hangul query that finds nothing is matched the same way by its jamo, so a syllable still being composed keeps its results (`/수시` → Equation, `/ㅍ` → Table; #1887). `/dlsdyd` and 인용 still being composed (`/인ㅇ`, `/인요`) stay reserved for Citation like `/인용`, so Quote does not appear and vanish on the way to it.
- Slash reference choices show computed display numbers with caption summaries (Equation: label), and search caption words, labels, kinds and display prefix/number; template-based forms such as `Figure 2`, `식 (3)` and `Table 1` remain one slash query. Section choices keep their heading names and creation behavior. Ordering and overflow use the existing shared menu; see [reference search and menu names](section-references-v1.md#editor).
- `/ref`, `/reference` and `/참조` list all reference kinds, including unlabeled headings. Figure and Table kind keywords (`figure` / `그림`, `table` / `표`) match their respective kinds. Empty queries retain labeled targets only, and unrelated queries do not list references unless their labels, captions or heading words match.
- Body Paragraph/Heading menus convert between prose and H1–H6 while preserving inline content; line breaks prevent conversion to a Heading. Tab/Shift+Tab changes level within H1–H6; Markdown `# ` creates a body H1. Title metadata remains independent. See [document title](document-editing-v1.md#document-title-255). The Callout block menu groups the same five kinds under the accessible Type separator and checks the current kind. If the current kind is Hint, See also, Attention, Caution or Error, it appears first as a checked, disabled item. Move and Delete remain in separate groups. Insert search recognizes English and Korean names and the five directive names.
- Block action menu exposes existing supported deletion, and for a table adding a row below or a column right of the caret's cell; Figure, Table and block Equation menus lead with the object tool row's Properties and content action; handle drag reorders through the existing editor operation. Unsupported document structures reject [native admission](document-support-v1.md). [Endnotes](footnotes-v1.md#editor) follow their first reference: their handle opens block actions but does not drag, they have no `+`, and a dragged block lands in the body.
- Text selection in supported paragraphs, headings, quotes, simple admonitions, table cells and Figure/Table captions offers Bold, Italic, Strikethrough, Subscript, Superscript, Inline code, Link, Inline Math, Cross-reference, Endnote and Highlight. Each button's tooltip names it with its shortcut where one exists (Bold Ctrl/Cmd+B, Italic Ctrl/Cmd+I, Strikethrough Ctrl/Cmd+Shift+S, Inline code Ctrl/Cmd+E, Link Ctrl/Cmd+'); Cross-reference uses a bookmark icon, as do reference choices in the slash menu; Endnote uses the slash menu's Endnote icon and is refused where the slash menu offers no Endnote ([footnotes](footnotes-v1.md#editor)). Ctrl/Cmd+, and Ctrl/Cmd+. toggle subscript and superscript; applying one replaces the other. Highlight puts the selection into the document's [highlight set](#highlight-sets-2020). Tab moves from the selection into the toolbar (in table cells and lists Tab keeps its cell/indent meaning); Escape or Shift+Tab returns with the selection unchanged.
- Figure selection shows the selection outline only. Explicit Edit, selected Enter or double-click on its image surface (including the pending frame and image-load error) opens Image/Alt text/Label fields. All captions are edited directly in the document; caption double-click keeps normal text selection. Metadata Apply preserves the live caption and its formatting. Figure metadata survives keyboard selection/focus movement. Done and pointer dismissal apply; Escape cancels. Core validation failure preserves values. The anchored popover, explicit replacement/rename and Mermaid source-entry contracts are in [Figure properties](figure-authoring-v1.md#anchored-figure-properties-757); cancelling never removes the Figure.
- `/figure` and `+` insert an empty Figure without opening its properties; the caret starts in its caption. Image-less Figures, with or without caption or label, remain as pending Figures with a dashed `No content yet` frame. Clicking the frame selects the Figure; existing Edit connects an image URL later. Pending Figures retain normal Figure metadata, numbering and references and are included in Save/Source. See [Figure authoring](figure-authoring-v1.md).
- Equations, Tables, inline math and section labels use the shared explicit properties form; Figure metadata uses the #757 popover described above: selecting a block opens no panel; Edit opens its explicit form (Equation in its document block with LaTeX, draft preview, number and label; Figure in a popover with image, alt text and label), with Apply/Cancel and Escape. Figure image surfaces, block/inline formula previews and Table metadata offer double-click through the same path; Enter on a selected Figure, Table or math node also opens properties (#557). Figure/Table caption and cell double-click keeps native text selection. Inline math has an explicit Cancel button and retains its unapplied draft on outside focus, Save/Source and tab switching. Edit, double-click and selected Enter focus the first field; closing retains a text selection inside the block or returns a [caret after the block](document-editing-v1.md#continuous-editing), so subsequent typing preserves it. Opening properties and focus restoration change neither document nor history; double-click while already editing leaves the existing form untouched. Unapplied changes appear in the tab row's draft indicator, whose help explains which content Save and Source include.
- Authoring restrictions, reference chips, caption text and errors stay visible. Authoring metadata is hidden at rest and revealed during interaction; actual labels remain explicit in properties/editing. Figure, Equation and Table numbers are computed for display and never written into their text. Core numbers [both bare and wrapped tables](table-caption-v1.md) regardless of caption or Label, subject to the shared numbering options. The [Number headings](heading-numbering-v1.md) checkbox in Document settings optionally numbers H1–H6 body sections in the document and Outline, leaves the frontmatter title unnumbered, and saves MyST numbering settings only.

### Body block context menu (#223)

In editable Visual view, secondary click on a body block opens its existing block menu
at the pointer, including Table, Figure and Equation. Shift+F10 and the Menu key inside
the editor open the current block's same menu by the caret. It shares the gutter menu's
items, icons, disabled reasons, command execution and Undo/Redo; no separate action data,
clipboard items, Core operation or CLI command is introduced. After any [web link action](#open-ordinary-links-725), a highlighted word offers that
word's [Highlight group](#highlight-sets-2020). The shared CommandMenu
fits inside the owning document viewport, including its right/bottom edges and panels.
Its shared surface is portaled beyond the fixed document scroll viewport, at the same
menu stacking level as file/tab action menus above the floating notification center.
An in-document origin retains its scroll/group bounds and endnote interaction ownership;
Table menus keep their existing Popover portal. A lower-right Delete row remains visible
and clickable without moving or changing the notification button.

A secondary click inside nonempty selected text retains that selection and the browser
menu. Outside the selected glyphs it moves the caret to the clicked text position or
selects the rendered atomic block before opening its menu. An inline NodeView (math,
citation or cross-reference) retains the engine's inline selection while its enclosing
block supplies the menu; Escape followed by typing preserves the surrounding content.
Inputs and code/equation source editing retain native menus; keyboard context-menu
entry with selected text also stays native. Read view, read-only documents and unavailable block targets keep the browser menu
except for the single [web link action](#open-ordinary-links-725) in Desktop Read. Folder/Outline and existing file/tab menus are unchanged.

The menu focuses its first enabled item. Escape and dismissal return focus to the
editor with its retained selection; clicking another control/document position keeps
the ordinary focus/caret handoff. Applying an action uses its existing selection and
history behavior. `read-view` verifies pointer/keyboard entry, handle-menu parity,
native boundaries, selection/focus return and conversion Undo/Redo. It also exercises
contextmenu before secondary mouseup (Linux ordering): the engine's later pointer
handling must not take focus from the menu or prevent Escape from closing it.
The original 640px Dark/Korean case clicked Delete where its row overlapped the notification
button, checks that the menu owns that hit and Undo restores the paragraph, and retains
the notification button's geometry and collapsed state. It asserts that the
closed notification button does not intersect the menu row, then hit-tests and clicks
the row center with the same deletion result.

### Unified action menus (#516)

Owner decision D2/M1 (2026-10-26, [#507](https://github.com/litzio/litzio/issues/507)):
block `⠿`/body context menus, `+`, slash and table row/column/table menus reuse `CommandMenu` with
action-specific 16px pinned lucide line icons, labels, optional real hints and group
separators. `+`/slash retain their Markdown-input hints as key chips; block actions
gain no invented keyboard shortcuts. Delete, Delete section, Delete table and
Delete row/column use the danger text/icon token and danger hover surface. Disabled
rows keep native disabled semantics and are skipped by arrow navigation; fixed-block
and draft reasons are exposed as accessible descriptions and tooltips. Boundary moves
also explain their direction: `There is no body block above this one.` /
`There is no body block below this one.` (Korean: `위로 이동할 본문 블록이 없습니다.` /
`아래로 이동할 본문 블록이 없습니다.`), using both tooltip and accessible description.
Fixed endnote reasons retain their priority. Otherwise an active properties
draft's Apply or Cancel reason precedes the boundary reason, so the menu explains
the user action needed before movement can become available.

Body Paragraph/Heading conversions offer H1–H6 and Paragraph for headings, excluding
the current level. Frontmatter title is not a block conversion target. No Duplicate
or list conversion is added.

Numbered-list block handles offer **List format / 목록 형식** (#734). It opens one
shared action-menu list with `1.`, `1)`, `a.`, `a)`, `A.`, `A)`, `i.`, `i)`, `I.`,
`I)` preview labels and a check on the current format. Bullet-list menus omit this
entry. Selection applies to the handle's top-level list, preserving its start,
items and nested lists' independent formats; cursor position does not retarget it.
One format change is one engine transaction and one Undo. Save uses the existing
Core `updateList` replay and its [ordered-format contract](document-support-v1.md#ordered-list-formats-734),
also available through CLI `--list` JSON. Choosing the current format leaves history
unchanged. The Editor renders each list's effective style and delimiter, including
nested lists, and its typed clipboard retains both through paste. Split, merge,
item deletion and Undo retain the containing list's attributes. Direct `a) ` typing
input rules and external HTML/PDF rendering are outside this change.

Move up / Move down swap the block with its adjacent body block through the same
reorder transaction as drag, with one-step Undo. They are disabled at boundaries,
for endnotes, and while that block
has an active properties draft, using the drag restriction reasons. Nothing moves
into endnotes. The leading H1 has no special movement restriction. A heading moves as one block; the existing separately
named Move section up/down and Delete section retain their section meaning. Save
uses the existing Core block-order replay (`moveBlock` semantics, `reorderBlocks`; CLI `move-block`);
Move up/down needs no Core operation or CLI command of its own. Delete paths, reference warnings and the table deletion
notice/Undo stay unchanged.

Gutter/table menus focus their first enabled row; Escape restores their opener.
Slash highlight/navigation and pointer selection keep focus in the editor.
Base UI File actions/folder menus share the 28px minimum row height, 4px/12px padding,
8px gap, 6px radius and 16px icon slot; their existing focus/highlight owner remains.

### Default heading choices (#575)

The default `+` and slash insert lists show Heading 2–6 in their existing Text
order. Search aliases and group order stay unchanged. #722 later expands body insertion to H1.
This changes Editor command discovery only; no Core semantic operation or CLI
surface is needed.

### Nested inline slash menu (#377)

The reference target form closes on Escape and outside pointer interaction, including when
the document has no labeled targets and the form has no autofocus control. Outside dismissal
preserves the clicked destination's focus; Escape returns focus to the editor. This applies
to both selection-toolbar insertion and an unresolved reference's editor, without changing
document content, and leaves slash insertion available without Reload (#427).

The slash menu also offers **Inline math** / **인라인 수식** in the Technical group.
Its Sigma icon matches the selection toolbar, and its key chip shows Ctrl/Cmd+Shift+6.
The item matches `math`, `equation`, `latex` and `수식`. It appears on the editable
caret surfaces below wherever the schema permits inline math. The document title,
code blocks and property fields keep their own text input.

Implementation scope: expose existing inline insertion paths on Core-backed editable inline
surfaces. Preserve top-level paragraph order/search/keys; omit block commands everywhere else.
No new Core semantic operation, CLI command, search ranking or gutter `+` change is needed.
Completion requires menu/insertion regressions and actual Save → Reload, including a citation-only
list item (#366), plus Editor tests, typecheck/build and documentation checks.

| Caret location | Citation / document reference | Endnote | Existing Core save contract |
| --- | --- | --- | --- |
| Top-level paragraph | Yes; existing full menu | Yes | Paragraph inline content |
| List item, including nested lists | Yes; inline menu only | Yes | `updateList` with typed item content; [native List contract](document-support-v1.md#supported-meaning) |
| Quote / simple admonition | Yes; inline menu only | Yes | `updateQuoteInlineContent` / `updateAdmonitionInlineContent` |
| Endnote definition | Yes; inline menu only | No | `updateFootnoteDefinition` permits citations/references and refuses footnote references |
| Table header/body cell | Yes; inline menu only | Yes | `updateTableCell` |
| Figure caption | Yes; inline menu only | Yes | `updateFigure` with inline caption content |
| Table caption | Yes; inline menu only | Yes | `updateTableCaption` with inline caption content |
| Body heading (H1–H6) | Yes; inline menu only | Yes | `updateHeadingInlineContent` |
| Code / property fields | No menu | No menu | Code and fields keep literal input |

The selection toolbar's Endnote follows the Endnote column at the selection's end.

The Editor schema mirrors these existing Core inline contracts (in particular, a definition
excludes `footnoteReference`). Menu eligibility and the existing endnote insertion guard use
that schema; the Editor introduces no new semantic rule. Figure/list Save uses the existing
typed content operations even though the dedicated Core `insertFootnote`/`insertCitation`
addressing surface does not include those locations. The same `insertCitation`, `insertReference`
and `insertEndnote` paths serve all locations. Arrows, Enter and Escape keep the shared menu's
existing behavior. See [citations](citations-v1.md), [references](section-references-v1.md) and
[endnotes](footnotes-v1.md) for their persistent contracts.

List and Figure round-trip validation compares the completed intermediate footnote snapshot that
`serializeFor` already verifies. This lets the existing Save replay edit a list before adding
its new definitions, just as other inline operations do. It still compares block count,
list structure, exact inline content and canonical stability; final writes still reject
missing definitions. No new persistent document combination is introduced.

Code block edits can be saved together with new endnote references (#393). Core compares
the code block round-trip count with the same completed footnote snapshot used for
serialization, matching the list and Figure checks. Save replay order is unchanged;
final writes still require real definitions. The literal `/` code probe in
`citation-authoring` remains separate from this Core/replay regression coverage.

### Source wrapping (#476)

Source soft wrapping is a CSS-only presentation change. The existing source-line spans, literal
newlines and generated gutter numbers remain; no Core/CLI semantic operation is needed.
`pre-wrap` preserves source whitespace, `overflow-wrap: anywhere` wraps unbroken text, and the
existing gutter width is reserved outside the wrapping text. Numbers remain on each source
line's first row. There is no clipping or document write.

## Outline docking verification #552

The docking boundary is 89rem (1424px). With docked Outline the Standard column fills the area
beside the 72px Activity bar, Sidebar and 256px Outline up to its 928px width. At default widths
the column stays at 872px as the Sidebar grows from 240px to 320px between 1440px and 1520px.
It reaches 928px at 1576px with docked Outline and keeps 928px from 1280px without it. At 1280–1423px the Outline starts closed and opens as an overlay. Explicit docked
open/closed choices survive resizing in page memory; entering overlay closes it without
replacing that choice. Reload restores the default. This is Editor interaction only;
Core/CLI semantics and persistent preferences do not change.

## Outline toggle (#590)

The TopBar Outline toggle opens and closes the panel. Escape closes the overlay and
returns focus to the toggle. Command Center offers Show/Hide outline commands.
This is Editor interaction only;
Core/CLI operations are not applicable.

## Heading folding (#521)

In Read and Edit, the heading gutter button toggles the section. Ctrl+Alt+L
(Cmd+Option+L on macOS) toggles the heading at the caret. Command Center offers
Fold all sections and Expand all sections. A right chevron marks folded headings
in the gutter and Outline. Clicking an Outline heading navigates to it, including
a descendant inside a folded section.

The heading stays visible. The fold hides the blocks that follow it within the
[Core section range](../adr/0003-document-addressing-identity-boundary.md),
including descendant headings. The next section's heading and labels and the
document's trailing endnotes remain visible. Read and Edit share folding state.
It is remembered by document path in the editor's local preferences and follows
the heading through editor position changes.
On reopening, a fold is restored only when exactly one heading matches its saved title and level.
Folding leaves Markdown, save state
and undo history untouched.

Selection or navigation into hidden content expands the affected folds first.
This includes Find, references, save error highlights and selection across a
section, including Select All when it reaches document scope. A direct edit targeting hidden blocks expands
those blocks and asks the user to repeat the edit. Folding while the selection
touches the body moves the caret to the fold's heading.

Screen examples at 1440px show the [expanded section](assets/heading-folding-521/expanded-1440-light.png)
and the fold indicator in [light](assets/heading-folding-521/folded-1440-light.png)
and [dark](assets/heading-folding-521/folded-1440-dark.png) themes.
The [640px layout](assets/heading-folding-521/folded-640-dark-ko.png) keeps the
heading gutter control available.

## Figure image filename (#652)

The Figure properties popover places File name (without extension) in collapsed Advanced, using
the existing shared Input and inline error surface. The explicit Rename action performs the Host
operation; Done/outside completion applies ordinary properties without renaming. Filename drafts
and errors reopen Advanced. See [Figure properties](figure-authoring-v1.md#anchored-figure-properties-757). It reuses the #504 Host rename,
other-document protection and notices. Eligibility and failure behavior are specified in
[Figure file name](document-editing-v1.md#figure-file-name-652); history and checkpoints in
[Figure-form image rename](editing-session-save-v1.md#figure-form-image-rename-652).
The Host chooses readable upload defaults without an extra paste dialog: drop retains even
`image.png`, while paste uses document numbering for unnamed/generic images and retains real
descriptive file names. No CLI surface is added because no new semantic operation is introduced.

## Desktop log folder (#712)

Desktop Settings → About also offers **Open log folder** / **로그 폴더 열기**
(#712), using the existing small outline button. It disables during the request and
reports a localized failure in the window notification center. This control is absent from HTTP Host and
Vite; the [Desktop diagnostic contract](desktop-distribution-v1.md#log-folder-and-process-diagnostics-712)
owns its fixed path, IPC and logging behavior.

## Settings document entry removal (#669)

App Settings has no document-settings entry. The inline document disclosure and Command Center remain the entry points.

## Activity bar (#671 / #1817)

The owner decisions are recorded in [#671](https://github.com/litzio/litzio/issues/671) and
[#1812](https://github.com/litzio/litzio/issues/1812). The Activity bar (**작업 막대**) is visible outside [tab full screen](#tab-full-screen-2037)
at the window's left edge, from below the title strip to the bottom, at `--layout-activity-bar-width`
(72px; 48px with names hidden) in every window width and Explorer state. Explorer opens beside it.

- **Top group:** Explorer, Assistant when available, then [Plugins](#plugin-settings-2125).
  These controls name Sidebar views: Explorer the folders
  (`aria-controls="sidebar-files"`) and Assistant the [Assistant roster](#assistant-roster-2344--2351)
  (`aria-controls="sidebar-assistant"`) and Plugins the list (`aria-controls="sidebar-plugins"`). Choosing a Sidebar view opens a collapsed Sidebar on its view, switches an open
  Sidebar to it, and collapses the Sidebar when its view is already shown. The item of the shown view has
  `aria-expanded="true"` and uses the selected surface/text and the shared current-navigation marker at the
  bar's left edge. The Sidebar remembers its last view as page memory beside its open state, so a layout change
  or Settings reopens the same view. The Assistant item's accessible name and tooltip are **Expand Assistant
  roster / 비서 명단 펼치기** or **Collapse Assistant roster / 비서 명단 접기**, followed by the conversations'
  combined status when there is one. Its icon carries the [conversations' status mark](main-agent-v1.md#대화와-표시)
  (three shapes: waiting or failed, working, finished and unseen) at its top-right corner, with no count; it
  follows the conversation list's reads even while the Sidebar is closed. While the bar is visible this item is the
  status's only place and the title-strip Assistant button only opens and closes the Assistant panel; in
  [tab full screen](#tab-full-screen-2037), which hides the bar, the title-strip button carries the same mark and
  status name instead. The separator below Plugins precedes [Workflows](workflows-v1.md#editor의-업무-흐름), which opens one task tab and stays outside More.
- **Middle group:** Each plugin's primary screen in the device's saved plugin ID order (#2532).
  Unlisted plugins follow in screen list order, which is also the fallback for invalid storage.
  Absent plugins retain their slots. Other windows follow local storage changes.
  Drag between visible, enabled middle items to reorder without opening a screen. The tab strip's insertion
  line marks the destination without shifting items. Escape or dropping elsewhere cancels the drag.
  Top and bottom groups stay fixed. More and keyboard navigation follow this order without reordering controls.
  Like Workflows, each item opens or selects its task tab through the same handler as Command Center.
  All task entries including Workflows are disabled during window-level operations and use the selected
  surface/text and `aria-current="page"` when their tab is active in the focused group.
- **Bottom group:** Notifications, Settings, Color mode and [Background service](#background-service-2869).
  While the [Settings modal](#settings-modal-2410)
  is open, its button uses the selected surface/text and `aria-current="page"`. The window notification
  button stays outside the shell history boundary and is placed over its reserved slot here
  ([Activity bar notifications](editor-layout-rules-v1.md#activity-bar-notifications-1994)).

Top and middle items show a 20px icon with the name below in 12/16px muted text, up to two lines; a longer
name ellipsizes. Each item's full name is its accessible name and right-side Tooltip. Bottom items are
compact icon-only buttons with Tooltips. Icons in the bar use one color: plugin SVG/PNG artwork is drawn
as its shape in the bar's text color. A fully opaque picture has no shape to draw, so the bar uses the
manifest's named icon (or the default) instead. The [plugin lists](#plugin-settings-2125) and
plugin screen tabs draw icons the same way, each in its own text color; a tab's icon follows the selected
and unselected tab text ([dark](assets/plugin-tab-icon-2817/after-1440-dark.png) ·
[light](assets/plugin-tab-icon-2817/after-1440-light.png)).

Settings → Appearance & language → **Activity bar labels / 작업 막대 이름** chooses **Show / 표시**
(default) or **Hide / 숨기기** (#1877). Hide removes the names below the icons: the bar narrows to
`--layout-activity-bar-width-icons` (48px), top and middle items become icon-only items of the same icon,
spacing and selected surface/marker, centered in the bar, and the name stays in each item's Tooltip on
hover and keyboard focus and in its accessible name. Every geometry that follows the bar width (title-strip
brand, Explorer and its overlay, document area, split availability, notifications) follows the narrower
bar, and the shorter items let more of the middle group fit before More. The choice is a device
preference like theme and accent ([preferences](editor-visual-language-v1.md#adjustable-values-and-preferences));
Show changes nothing in the bar.

When the window height cannot hold every middle item, the items that fit stay and a **More / 더 보기**
item replaces the rest. It opens a Popover beside the bar with a **Search screens / 화면 검색** Input and
the whole middle group as icon + name rows, so the list stays the same whatever the window height. Enter
in the search runs the first match; choosing a row runs it and closes the Popover; Escape returns focus to
More. The middle group always keeps room for More; a window lower than that scrolls the bar, so More stays
reachable.

The Explorer icon is centered in the PanelHeader / document tab-row band (y 40–73px). The bar is one
Tab stop (`role="toolbar"`, vertical): Up/Down move between items and wrap, Home/End go to the first and
last item, Enter/Space run the item, and the last focused item is the Tab stop. The notification button joins Up/Down/Home/End at its slot but, being outside the toolbar's
DOM, keeps its own Tab stop after the shell. Pointer use of the bar never counts as an outside pointer for the narrow Explorer overlay.
Command Center keeps its Explorer, screen, Workflows, Plugins and Settings commands, and has a matching
Expand / Collapse Assistant roster command in the main window.
Korean captures [without screens](assets/greeting-2872/after-browser.png) and with synthetic plugins: [1440 light](assets/activity-bar-2484/light.png),
[1440 dark](assets/activity-bar-2484/dark.png) and [1440×700 More](assets/activity-bar-2484/more.png).
Reordering at 1440×700 in light mode ([drag](assets/activity-order-2532/light-drag.png), [drop](assets/activity-order-2532/light-drop.png))
and dark mode ([drag](assets/activity-order-2532/dark-drag.png), [drop](assets/activity-order-2532/dark-drop.png)).
This is shell interaction only; no Core semantic operation or CLI command is needed.

### User button (#2797)

On the start screen, Desktop greets a named user with **Welcome, Alex Kim / 홍길동 님, 문서를 시작하세요**.
The greeting is the only persistent account display on the start screen, and its user-opened detail card
may repeat the name and initials alongside it.
The 36px round button before the greeting has a 28px circle with the chosen letters or a person icon if
letters are unavailable. Its accessible name and Tooltip say **User info / 사용자 정보**. Enter, Space or a
click opens a Popover below it with name, title, department, email and account, omitting missing values.
Escape or a click on the empty canvas returns focus to the circle. Clicking another control leaves focus there. **View in Settings**
opens About. With a document open, About is the only place to see the Desktop account.

Without a name, while waiting, in the browser or with Person icon selected, show **Start a document / 문서를 시작하세요**
alone. Reserve the button height in either case. The single line ellipsizes at its available width. Actions
align right and wrap together based on space, independently of the lookup.

[Light](assets/greeting-2872/after-light.png) · [Dark](assets/greeting-2872/after-dark.png) ·
[1920](assets/greeting-2872/after-wide.png) · [640](assets/greeting-2872/after-small.png) ·
[English](assets/greeting-2872/after-english.png) · [Card](assets/greeting-2872/after-card.png) ·
[Person icon](assets/greeting-2872/after-person.png) · [Browser](assets/greeting-2872/after-browser.png)

### Background service (#2869)

The compact server button at the bottom of the bar includes the connection state in its accessible
name and Tooltip. The corner mark is an 8px success or warning dot, a hollow ring while connecting, or a larger
danger mark with an exclamation point when disconnected. The 2px cutout follows the surface behind it.

The browser card shows service status and the Host's run-as account. Desktop describes the service and offers **Open in browser**
and **Stop background service**. Either action closes the card. **Reconnect** appears on failure and is disabled
during a Desktop connection attempt. Success keeps focus in the card. Failure closes it and opens the
[recovery dialog](desktop-distribution-v1.md#connection-and-sample-messages-1156-1157), even after dismissal of the notice. Observation and notifications continue with the card closed.

The service button remains in the main window's bottom group with labels hidden. Detached windows and tab full screen
have no visible bar. The shared Popover opens to the right of the bar, bottom aligned and scrolling
inside when needed. Escape and outside press, including a click on the blank start canvas, close it and return
focus to the trigger unless another control took focus.

[Browser service card with a synthetic account](assets/greeting-2872/after-service.png).


## Localized feature samples (#528)

Desktop and the development Editor offer **Open sample document** on the start screen and in
Command center. The command is also available with a document open, uses the current UI language
at dispatch time and preserves existing tabs through ordinary Open. Korean and English notes have
the same structure and supported features: heading numbering and section references, formatted
inline content, links and math, nested bullet/ordered lists, code, quote and admonitions, a labeled
captioned table, numbered equation, asset image and Mermaid Figure, references with authored
templates, endnote, citation and a local BibTeX bibliography. Most content is a worked, illustrative
48 V converter current-loop design note, with explicit separation between assumptions and tests.
The reference book's bibliographic data is verified against its
[publisher record](https://link.springer.com/book/10.1007/978-3-030-43881-4).

When sample preparation fails, the Host omits sample paths and reports a sample problem alongside
the ordinary startup response. The Editor keeps opening the argument/restored document or shows
the ordinary start screen, with a standing translated warning. A folder conflict explicitly says
the existing folder was kept. No sample command or start action is shown for an unavailable sample;
this is separate from document Open admission and does not show a native-document refusal Alert.

The Host supplies writable copies; [sample distribution](desktop-distribution-v1.md#native-sample)
defines version replacement. HTTP Host omits the sample command and start offer. Changing UI
language affects the next selection, not an open document's content or editor state.

## Non-overlapping opened folders (#702)

The [2026-10-29 ADR-0009 amendment](../adr/0009-multiple-opened-folders.md#amendment-2026-10-29-non-overlapping-roots-702)
replaces nested Sidebar sections. A successful Open of a descendant expands the existing section,
its intermediate folders and the requested folder. After the picker closes, the row
receives focus, shows the inset focus ring even when Open was clicked with the mouse, and is scrolled
into the Files panel; a collapsed sidebar opens. The ring disappears when focus leaves
([capture](assets/explorer-one-highlight-2802/after-open-child.png)). The row gets no selected surface,
which belongs only to the open file ([ADR-0009 amendment](../adr/0009-multiple-opened-folders.md#amendment-2026-12-24--이미-열린-폴더의-하위-폴더-표시-2802)). The notice reads
“이미 열린 폴더 {{name}} 안에 있습니다” / “Already inside the opened folder {{name}}.”
Same-root Open still relists in place and respects manual section collapse.

Opening an ancestor replaces its descendant sections at their first position. Cached listings and
child expansion move into the ancestor; each absorbed section's visibility becomes its child-folder
expansion. Missing intermediate branches are listed lazily. Unrelated sections, open tabs, active
path, dirty content and editor history remain. Late requests for removed sections cannot overwrite
the new tree. Recent Open uses this same path. Restoring nested saved roots reduces them in either
order without notices/focus or preference writes, retaining the surviving root's saved visibility;
explicit navigation remembers the final reduced list after all restoration requests settle (#367).

Containment uses the existing Host-normalized text and separator boundaries, with no new case,
symlink, junction or UNC identity policy (#372 remains deferred). This is Editor navigation only;
no Core/CLI semantic operation, document write or Host state is added.

## Color mode entry (#798)

The Activity bar's bottom group stacks Notifications, Settings, the icon-only theme toggle and Background service in both Explorer states (#1042, #1994). The theme button displays the current Light/Sun or Dark/Moon state in its icon, localized accessible name and tooltip. Click, Enter or Space toggles immediately between the two choices and retains button focus. Settings' update dot stays separate. Command Center offers the same two choices with English and Korean search aliases.

All three entry points share the live App choice, `writeTheme` storage and `applyTheme`, including the Desktop bridge. Settings retains its existing selection markup with two choices. Failed storage retains the live choice and describes the failure in a popover attached to the Settings selector or in the notification center when Settings is closed. Accent/page style remain in Settings. This device display preference has no Core operation or CLI parity requirement.

`pnpm browser:test color-mode` checks first OS resolution, persistence across reload and later OS changes, Activity bar geometry, keyboard toggling, Settings and bilingual command parity, and storage refusal. The existing `ui-language` assertions retain explicit theme/native-control synchronization.

## Document table display (#902)

Table display choices are identified by document path; the default remains device-wide.

Settings → Appearance & language sets the new-document table default (Wrap long text /
Single line). Paths without an override follow it. Table block menus have a separate
View group with a document-scoped checkbox; the command center provides the same
label and current value in Edit and Read. These actions
change only device preferences, never editor history or document files. Default-valued
overrides are removed. Successful Rename transfers the path preference with the tab
and session locator. Reopening restores it. See [table presentation](table-interaction-v1.md#per-document-table-presentation-902).

## Document action visibility (#973)

#973 visibility follows document tab identity, including newly created, restored and
still-loading document tabs. Session readiness disables actions; it does not hide them.

## Hidden tab navigation (#972)

The fixed count button reuses the shared file/action DropdownMenu. Its 28px target
leaves room for tab identity at 640px; overflowing tabs use 4px internal padding
and gaps, and their lists yield the horizontal inset
while retaining a 1px end gutter for rounded browser scroll extents. Active-tab
reveal uses actual fractional bounds and scrolls only its own tablist. Each group
reveals its selected tab when selection, tab membership, order or list width
changes. Other renders preserve horizontal scrolling. Resizing an individual tab
keeps an already visible selection in view without bringing a hidden one back. Same-name
labels, dirty state, close, move and open-right operations remain unchanged.
At 640px the existing minimum-group-width rule merges groups; overflow is also
verified independently in two groups at 1280px, without changing that rule.

## Settings modal (#2410)

The Activity bar and Command Center open Settings over the current workbench. The normal
entry opens Appearance. The title strip's Update button opens Updates after a
failed download. Manage sets… opens [Highlight sets](#highlight-sets-2020), the Assistant's setup
action opens Assistant. Each entry in the navigation selects a category in the detail pane.
Opening an already open Settings changes its category in place. Window-level loading, file operations
and a pending continuation disable entry. Tab-owned Save and Source work still allow Settings
diagnostics, with restart controlled by the pending-work guard.

Settings uses the shared Dialog with a title and close button above category navigation and
a scrollable detail pane. The shell keeps its current tab, groups and panel layout under the
backdrop. Focus starts on the selected category and stays in the modal. Escape, the close
button and the backdrop dismiss it and return focus to the opener, with the Activity bar
Explorer item as fallback when the opener is gone. A nested confirmation handles its own
Escape and outside press first. The shared Dialog blocks document shortcuts and keeps
native input Undo/Redo within the active modal. Assistant and Host work keep running.

Theme, page style, language, accent and [Activity bar labels](#activity-bar-671--1817)
apply immediately through the [profile-local preference paths](editor-visual-language-v1.md#adjustable-values-and-preferences).
[Account connections](plugin-stage1-v1.md#계정-연결) follows Assistant in both browser and Desktop Settings. A plugin screen can open it directly.
Saving & recovery groups recovery records, the Host [time series cache](timeseries-v1.md#캐시-관리)
and, on Desktop, [app reset](app-reset-v1.md) in one untitled card. The first row shows the local
record count and 10-day retention period. Clear all requires confirmation. Individual records
are reviewed from the start screen. The cache row reads usage and limit on open and after Clear,
which needs no confirmation. Desktop channel, release notes and update actions use
the [Desktop bridge](desktop-distribution-v1.md). [Assistant settings](main-agent-v1.md#연결과-설정)
save automatically in order. Closing discards local settings drafts and reopening starts a fresh
visit. Document selection, Undo history and unapplied metadata stay with their editor session.
Settings opens only through an explicit entry in the current window. Errors from settings
operations use the shared notification controls within the modal focus boundary.

Korean reference captures:
[1440 light](assets/settings-3004/after-appearance-light.png),
[1440 dark](assets/settings-3004/after-appearance-dark.png),
[1920 light](assets/settings-modal-2410/ko-1920-light.png),
[640 light](assets/settings-modal-2410/ko-640-light.png),
[640 dark](assets/settings-modal-2410/ko-640-dark.png),
[recovery confirmation](assets/settings-modal-2410/ko-1440-confirm.png),
[saving and recovery light](assets/settings-3004/after-recovery-light.png),
[saving and recovery dark](assets/settings-3004/after-recovery-dark.png).

## Plugin settings (#2125)

작업 막대에서 탐색기·비서 다음의 **플러그인**은 현재 탭을 유지한 채 사이드바 보기를 고른다. 명령 센터의 **플러그인**은 검색칸에 초점을 둔다. 파일 미리보기의 **공식 플러그인 둘러보기**는 공식 묶음을 펼쳐 보여 준다. 업데이트 알림은 한 건이면 상세를, 여러 건이면 목록을 연다. 주 창의 탭 전체화면에서 파일 미리보기·여러 건의 업데이트 알림으로 목록을 열면 전체화면을 끝낸다. 명령 센터의 플러그인은 탐색기처럼 탭 전체화면에서 비활성화한다. 사이드바가 없는 떼어낸 창에서는 파일 미리보기의 **공식 플러그인 둘러보기**를 표시하지 않는다.

사이드바에는 검색칸, **설치됨**과 [빌드의 공식 배포처](plugin-stage1-v1.md#빌드에-포함하는-기본-배포처), 이어 등록한 배포처마다 한 묶음이 있다. 배포처별로 독립적으로 읽고 설치된 ID는 제외한다. 읽는 동안 수를 생략하고 실패하면 그 묶음에 사유와 재시도를 둔다. 위아래에 고정된 제목을 누르면 그 묶음으로 이동하며 제자리의 제목은 접고 편다.

설치된 플러그인과 두 배포처 목록은 이름 앞에 플러그인 아이콘을 16px로 그린다. [작업 막대](#activity-bar-671--1817)처럼 글자색 한 가지로 그리며, 화면이 없는 플러그인도 신분증의 아이콘 이름을 쓴다. 배포처 목록은 목록 자료의 아이콘 이름만 쓰므로 그림 파일 아이콘은 기본 아이콘(`LayoutDashboard`)으로 보인다. 신뢰하지 않은 플러그인의 그림, 설치본이 바뀌었거나 읽을 수 없는 플러그인도 기본 아이콘이다. 아이콘은 장식이며 접근성 이름에 넣지 않는다.
각 묶음은 이름순이다. 모두 업데이트 진행과 전체 업데이트 확인·적용 뒤의 **최신 버전**은 설치됨 제목 줄의 단추 자리에 표시한다. 폭이 좁으면 순서만 보이고 전체 문장은 접근성 이름과 툴팁으로 제공한다. 같은 높이의 행에 이름, 한 줄 설명과 오류·진행·연결 정보 필요·새 버전·꺼짐·호환 불가만 표시한다. 꺼진 아이콘과 이름은 흐린 색이다. 새 버전은 강조색으로 표시하고 꺼져 있으면 ‘새 버전 · 꺼짐’으로 함께 알린다. 오류와 연결 정보 필요가 앞선다. 업데이트 확인 실패는 상세에서만 알린다. 새로 설치하거나 업데이트를 적용하다 실패하면 목록과 상세에 표시한다. 이미 설치된 플러그인을 다른 창이나 CLI에서 교체하다 실패한 경우에는 이 창에 표시하지 않는다. 출처를 바꿔 설치에 성공하면 이전 오류를 지운다. 필수 비밀값이 비었거나 켜진 플러그인에 healthCheck가 있고 선언한 설정이나 비밀값이 비었으면 연결 정보가 필요하다고 표시한다. 이름·설명·확장자(첫 점 생략 가능)와 소개를 함께 검색한다. 소개는 선택하거나 검색어를 넣을 때만 요청하고 늦게 온 결과를 보탠다. JSON 소개와 OVERVIEW 본문을 검색하며 README는 검색에서 제외한다.

검색칸과 목록에서 위아래로 이동하고 Enter로 연다. 창에 하나인 **플러그인: 이름** 상세가 보이면 방향키를 따라 내용도 바뀐다. 다른 탭을 보는 동안은 Enter나 클릭으로만 연다. 뜬 사이드바는 선택하면 닫힌다. 행의 우클릭이나 Shift+F10으로 탭을 바꾸지 않고 켜기·끄기·업데이트·확인을 실행한다. 제거와 설치는 해당 상세에서 확인한다.

상세는 사이드바와 독립된 작업 탭이다. 큰 아이콘 오른쪽에 이름과 버전·출처, 설명, 동작을 세로로 배치한다. 업데이트·열기·스위치와 켜짐/꺼짐·더 보기를 동작 줄에 둔다. 업데이트 확인 중·최신 버전·확인 실패는 더 보기 오른쪽에 표시하고 폭이 부족할 때만 다음 줄로 내린다. 열기는 실행 중인 기본 화면을 연다. 오류의 설명과 다시 설치·다시 시작도 이름 아래에 둔다. 더 보기에는 이 플러그인의 업데이트 확인과 제거가 있고 다른 출처에 설치된 같은 ID의 내용이 공식과 다르거나 확인되지 않으면 호환되는 공식 배포처 것으로 받기도 제공한다.

설치·교체·제거는 단추 아래 Popover로 내용과 대상을 확인한다. 확인·취소 순서이고 첫 초점은 취소다. Escape와 바깥 클릭으로 닫으며 다른 머리 동작을 잠근다. 확인한 등록과 설치본, 배포처와 꾸러미 해시가 달라지면 확인을 무효화한다. 설치·업데이트 중에는 단추 자리에 단계를 보인다. 설치 직후에는 시작 안내를 강조한다. 제거 확인에는 설정·비밀값·저장된 값·데이터 폴더를 지우며 문서는 보존한다고 명시한다. 원본 폴더에서 설치한 경우 원본 폴더도 보존한다고 알린다. 직접 제거하면 같은 탭을 배포처 상세로 바꾸거나 항목이 없으면 닫고, 외부에서 제거했을 때만 사라졌다고 알린다. 제거하거나 공식 배포처 것으로 바꾸는 데 실패하면 상세에 이유를 표시한다. 그사이 다른 플러그인을 선택하거나 상세 탭을 닫았으면 목록 오류 알림에 대상 이름과 이유를 표시한다.

제거를 마치고 데이터 폴더나 저장소 파일이 남으면 알림 센터에 경로와 [경로 복사]를 표시한다. 저장소 파일은 재설치하면 남은 값을 이어 쓴다고 안내하며 [다시 지우기]를 제공한다. 같은 ID의 등록이 확인되면 알림을 거두고, 다시 지우는 시점에도 Host가 미등록 상태를 확인한다.

[소개 파일](plugin-stage1-v1.md#플러그인-소개와-사용-방법)이 마크다운이면 상세 탭 폭 56rem 이상에서 본문을 왼쪽, 쓰는 법·설정·상세 정보를 오른쪽에 약 1.7:1로 나눈다. 두 열의 전체 폭은 88rem까지다. 좁으면 한 열에 쓰는 법과 설정·상세 정보부터 놓고 이어서 본문을 표시한다. README 본문 위에는 ‘README에서 가져온 내용입니다.’를 표시한다. 새 버전의 소개이면 본문 위에 버전도 알린다.

첫머리의 문서 머리말과 플러그인 이름과 같은 첫 제목 1은 생략한다. 본문 제목은 플러그인 이름 아래 두 번째 단계부터 표시한다. 표의 글자 크기는 본문과 같다. 긴 표와 코드 블록은 각각 가로로 스크롤한다. 짧은 행의 빈칸을 채우며 표가 지나치게 커지면(본문 전체 65,536칸 초과) 표 문법을 글자로 표시한다. HTML도 글자로만 보인다. 그림은 소개에 함께 실린 자료만 쓰고 단독 문단의 그림 아래에 대체 글을 표시한다. 그림 단추를 누르거나 Enter·Space를 누르면 확대 창이 열린다. 글자나 그림에 걸린 HTTP(S) 링크는 누를 때만 외부로 열고 `#제목`은 같은 본문 안에서 이동한다. 다른 경로와 주소는 글자로만 보인다.

한국어 예시에서 [배포처의 본문](assets/plugin-overview-3067/overview-1440-light.png), [그림과 표](assets/plugin-overview-3067/more-1440-light.png), [설치본](assets/plugin-overview-3067/installed-1440-light.png), [README](assets/plugin-overview-3067/readme-1440-light.png), [JSON 소개](assets/plugin-overview-3067/before-1440-light.png)를 비교할 수 있다. [어두운 테마](assets/plugin-overview-3067/overview-1440-dark.png), [넓은 창](assets/plugin-overview-3067/overview-1920-light.png), 좁은 창의 [밝은 테마](assets/plugin-overview-3067/overview-640-light.png)와 [어두운 테마](assets/plugin-overview-3067/overview-640-dark.png)에서도 같은 안내를 제공한다.

JSON 소개가 본문이면 상세 탭 폭 104rem 이상에서 그림 | 쓰는 법과 설정 | 할 수 있는 일·알아 둘 점, 56rem 이상에서 그림과 소개 | 쓰는 법과 설정, 그보다 좁으면 한 열이다. 그림은 확대할 수 있다. 세 열은 약 2.3:1:1, 두 열은 약 1.7:1로 나눈다. 두 열에서 그림 아래의 할 수 있는 일과 알아 둘 점은 들어갈 때 나란히 둔다. 새 버전 안내는 그림 설명 오른쪽에 두고 폭이 부족하면 다음 줄로 내린다. 소개가 없으면 설명과 알려진 사용 방법·설정을 한 열에 모은다. 소개 읽기에 실패해도 설치와 재시도가 가능하다. 연결 정보를 입력하는 안내는 쓰는 법에 한 번만 표시한다.

상세 정보에 신뢰·확인 값(설치한 플러그인은 ‘설치본 확인 값(SHA-256)’, 설치 전은 ‘꾸러미 확인 값(SHA-256)’)·실행 권한과 연결된 Host의 SDK 버전(설정 → 정보와 같은 GET /api/host-capabilities의 pluginSdkVersion, 없으면 생략)을 둔다. 첫 활성화에는 실행 권한과 업데이트의 신뢰 정책을 알리는 대화상자를 연다. 등록별 일반 설정과 비밀값 초안은 다른 플러그인이나 탭으로 이동해도 유지된다. 상세를 닫기 전에 일반 입력에서 초점을 빼 자동 저장을 요청하고 저장하지 않은 비밀값은 버린다. 작업 탭은 그룹 이동과 닫은 탭 다시 열기를 지원하고 창 새로고침 때 자동 복원하지 않는다.

사이드바 머리에서 전체 업데이트를 확인한다. 설치됨 옆 [모두 업데이트]는 전체 수와 현재 순서를 보이고 한 번에 한 항목을 적용한다. 적용과 진행 상태는 창이 소유하며 사이드바나 상세를 닫아도 계속된다. 더 보기에는 [배포처 관리], [폴더에서 추가…], [GitHub에서 추가…]와 Desktop의 [플러그인 폴더 열기]가 있다. [배포처 관리]는 별도 **플러그인 배포처** 탭을 연다.

플러그인 배포처 탭의 [배포처 추가…]에서 조직이 제공한 웹 주소 또는 폴더 경로를 붙여넣거나 입력란 옆 [선택…]으로 Host의 공용 폴더 선택 창(FolderDialog의 선택 전용)을 열어 고른다. 이 창은 Host가 볼 수 있는 폴더를 열린 폴더 범위와 무관하게 탐색하며, Desktop과 브라우저가 같은 Host 요청을 쓰므로 둘 다 제공한다. 연결된 네트워크 드라이브는 시작 위치의 드라이브로 보이고 UNC 주소는 경로 편집으로 입력한다. 고른 경로는 입력란에 채워지고 [추가]로 확인한다. 주소를 저장할 때 실행 권한을 안내하고,
[설치]를 누르면 해당 등록에 대한 신뢰 확인을 한 번 연다. 취소하면 원래 [설치] 단추로 돌아온다.
배포처 선택 목록과 설치 목록은 목록 파일의 이름을 사용하고, 이름이 생략된 곳에서는 주소를 표시한다.
기타 배포처의 주소 선택 상자 오른쪽에는 [배포처 추가…], [새로고침], [제거…]를 둔다. 공식 배포처가 구성되어 있고 쓰기 가능한 폴더 배포처를 선택하면 [공식 배포처에서 가져오기…]도 표시한다. 폭이 부족하면 버튼 묶음은 선택 상자 아래로 내려간다.
공식 배포처는 관리 탭 위에 주소와 [배포처 주소 복사]를 둔다. 기타 배포처는 선택 상자 아래에 전체 주소와 [배포처 주소 복사], 종류(폴더·웹)를 표시한다.
기타 배포처에는 쓰기 상태(확인 중·쓰기 가능·읽기 전용)도 표시하며, [배포처 쓰기 상태 설명]의 hover와 키보드 focus에서 올리기와 배포 제거 가능 여부를 안내한다. 웹 배포처는 항상 읽기 전용이다.
[제거…]는 설치본이 계속 작동하고 배포처를 다시 추가하면 업데이트를 받을 수 있음을 알리는 확인창을 연다. 취소하면 [제거…]로, 제거하면 남은 배포처의 선택 상자로 돌아간다. 마지막 배포처를 제거하면 빈 상태의 [배포처 추가…]로 돌아간다. 제거 뒤 설치본 상세에는 배포처 제거됨을 표시한다.

기타 배포처에서 걸러내기는 이름과 설명에 적용한다. 배포처 없음·빈 목록·일치 결과 없음은 각각 표시한다.
기타 배포처 목록은 선택한 배포처의 항목만 카드 한 장에 담는다. 각 행은 이름 아래에 배포처와 내 PC의 버전을 함께 표시하고 설치 전에는 배포처의 버전만 표시한다. 오른쪽에는 [게시 기록 비교 또는 설치 상태](plugin-stage1-v1.md#플러그인-배포처-plugin-sources) 하나와 기본 동작을 최대 하나 둔다. 상태에 마우스를 올리거나 키보드 초점을 두면 설명과 호환 조건, 공식 판과의 차이를 읽을 수 있다.

쓰기 가능한 폴더의 [내 플러그인 올리기…]는 목록이 비어 있어도 쓸 수 있다. 새로 올릴 플러그인과 마지막으로 올린 뒤 내 PC에서만 바뀐 플러그인 중 하나 이상 또는 모두 선택해 올린다. [양쪽 모두 바뀜]과 [비교할 기록 없음]은 목록의 각 행에서 [맞추기…]로만 올릴 수 있다. 같은 ID가 있으면 배포처의 판이 바뀌고 다른 사람도 그 판을 받을 수 있음을 알린다. 빈 폴더를 추가하면 배포처를 만들지 묻고 이름을 받는다.

[공식 배포처에서 가져오기…]는 대상 배포처와 공식 목록을 대화상자에 표시한다. 체크박스로 하나 이상 또는 모두를 선택해 가져오며, 공식 목록 조회 오류는 대화상자 안에 표시한다. 기타 배포처의 같은 ID는 SHA-256을 비교해 상태 안내에 [공식과 같음] 또는 [공식에 새 버전]을 표시한다. 공식 목록을 읽을 수 없으면 비교를 생략한다. 해시가 다른 항목에는 다시 가져오면 공식 판으로 바뀐다는 안내와 쓰기 가능한 폴더의 행 더 보기 메뉴에서 [공식 판 가져오기]를 제공한다.

[가져오기 대화상자 밝은 테마](assets/plugin-mirror-2279/dialog-1440-light.png) · [어두운 테마](assets/plugin-mirror-2279/dialog-1440-dark.png)

쓰기 가능한 기타 폴더 배포처의 행 더 보기 메뉴에는 [배포 제거…]를 둔다. 배포처 [제거…]와 같은 DangerConfirmation을 쓴다. 「플러그인 배포를 제거할까요?」 확인창에서 [배포 제거]로 확인한다. 확인창은 플러그인 이름과 함께 이미 설치한 사람은 계속 쓸 수 있지만 이 배포처에서 업데이트하거나 다시 설치할 수 없다고 안내한다. 확인하면 설치 여부에 관계없이 배포 목록에서 해당 행이 사라진다. 배포 제거·올리기·공식 판 가져오기를 마치고 꾸러미나 소개 파일이 남으면 알림 센터에 배포처, 전체 파일 이름과 [다시 지우기]를 표시한다. 다시 지우기는 해당 작업에서 남은 이름만 같은 배포처에 보낸다. 다시 지운 뒤에도 남은 파일만 표시하며 모두 정리되거나 현재 목록에 포함되면 알림을 거둔다.
[받기…]는 이 PC의 설치본을 선택한 배포처의 것으로 바꿀지 확인한다. [맞추기…]에서는 배포처 것으로 받기와 내 것 올리기 중 하나를 고른다. 받기 전에 설정과 데이터가 유지되며 원본 폴더 또는 GitHub와의 연결이 끊기고 이후 업데이트는 이 배포처에서 받는다고 안내한다. 새 출처의 실행 권한과 신뢰 조건을 표시하며 처음 초점은 취소다. 올리기는 배포처의 판을 바꾸고 다른 사람도 그 판을 받는다고 안내한다. 전환이 끝난 줄은 [설치됨]을 표시하고 다음 변경부터 [업데이트]를 제공한다. 설치본 상세에도 새 출처를 표시한다.
설치·전환·업데이트·게시 실행 중에는 적용 단추를 비활성화하고 Host가 기록한 단계를 보여 준다.
탭을 바꾸거나 플러그인 탭을 닫았다 다시 열면 Host의 진행 정보를 다시 읽는다.
실패한 단계와 사용자가 할 수 있는 조치는 해당 행이나 입력 곁에 표시한다.
Tab으로 배포처 선택과 목록 안의 조작에 접근한다.

| 기준 화면 | 1440px 한국어 밝음 | 1440px 한국어 어두움 |
| --- | --- | --- |
| 사이드바 | [보기](assets/plugin-browse-2943/list-1440-light.png) | [보기](assets/plugin-browse-2943/list-1440-dark.png) |
| 설치 전 | [보기](assets/plugin-browse-2943/official-1440-light.png) | [보기](assets/plugin-browse-2943/official-1440-dark.png) |
| 설치 확인 | [보기](assets/plugin-browse-2943/ask-1440-light.png) | [보기](assets/plugin-browse-2943/ask-1440-dark.png) |
| 설치 중 | [보기](assets/plugin-browse-2943/progress-1440-light.png) | [보기](assets/plugin-browse-2943/progress-1440-dark.png) |
| 설치 직후 | [보기](assets/plugin-browse-2943/done-1440-light.png) | [보기](assets/plugin-browse-2943/done-1440-dark.png) |
| 연결 정보 | [보기](assets/plugin-browse-2943/setup-1440-light.png) | [보기](assets/plugin-browse-2943/setup-1440-dark.png) |
| 원본 폴더에서 설치한 플러그인 제거 확인 | [보기](assets/plugin-cleanup-3007/local-1440-light.png) | [보기](assets/plugin-cleanup-3007/local-1440-dark.png) |
| 배포처에 남은 파일 | [보기](assets/plugin-cleanup-3007/bundles-1440-light.png) | [보기](assets/plugin-cleanup-3007/bundles-1440-dark.png) |
| 배포처 관리 | [보기](assets/plugin-sources-3006/team-1440-light.png) | [보기](assets/plugin-sources-3006/team-1440-dark.png) |
| 공식 배포처 | [보기](assets/plugin-sources-3006/official-1440-light.png) | [보기](assets/plugin-sources-3006/official-1440-dark.png) |

[배포처에서 설치한 플러그인 제거 확인](assets/plugin-cleanup-3007/catalog-1440-dark.png) · [제거 뒤 남은 위치](assets/plugin-cleanup-3007/retained-1440-dark.png) · [640px 알림](assets/plugin-cleanup-3007/bundles-640-dark.png) · [1920×1080 알림](assets/plugin-cleanup-3007/bundles-1920-dark.png)

[읽기 전용 배포처](assets/plugin-sources-3006/readonly-1440-dark.png) · [내 플러그인 올리기](assets/plugin-sources-3006/publish-1440-dark.png) · [맞추기](assets/plugin-sources-3006/match-1440-dark.png) · [더 보기](assets/plugin-sources-3006/menu-1440-dark.png) · [640px 배포처](assets/plugin-sources-3006/narrow-640-dark.png) · [1920×1080 배포처](assets/plugin-sources-3006/wide-1920-dark.png)

[고정한 묶음 제목](assets/plugin-browse-2943/pinned-1440-light.png) · [소개 검색](assets/plugin-browse-2943/search-1440-dark.png) · [모두 업데이트](assets/plugin-browse-2943/batch-1440-light.png) · [업데이트 확인 완료](assets/plugin-browse-2943/latest-1440-light.png)

합성 자료로 확인한 [640px 목록](assets/plugin-browse-2943/list-640-dark.png) · [640px 상세](assets/plugin-browse-2943/detail-640-dark.png) · [1920×1080](assets/plugin-browse-2943/done-1920-light.png) · [2560×1392 새 버전](assets/plugin-browse-2943/update-2560-dark.png) · [2560×1392 소개 없음](assets/plugin-browse-2943/simple-2560-light.png)

## Assistant roster (#2344 / #2351)

In the main window, the Sidebar shows the Assistant roster when chosen with the Activity bar's
[Assistant item](#activity-bar-671--1817). Detached windows have no Assistant item or roster. The view's
PanelHeader names **Assistant / 비서** and holds New conversation, in the place and size of the Explorer header.
Below it is one list of every conversation not archived, in the Host order of the conversation history, without
group headings; each row's state mark and activity line tell the states apart. A long list scrolls inside the view.
An empty list says **No conversations yet. / 아직 대화가 없습니다.**

Click, Enter or Space on a roster row opens the conversation in the Assistant panel, or selects its
[conversation tab](#assistant-conversation-tabs-2349) when it has one. The conversation open in the panel uses the
same selection surface as the open file row; after a conversation tab had the focus, that tab's conversation does. Each row is independently reachable by Tab.
Activating a conversation or starting a new one dismisses the narrow Sidebar overlay, as file activation does;
Escape in the overlaid roster returns focus to the Assistant item, and closing the overlaid Assistant afterwards
returns focus there too. [Conversation behavior](main-agent-v1.md#대화와-표시).

A row waiting on one question with two to four choices, neither secret nor a permission request, shows the choices
as outline sm Buttons on one wrapping line below its activity line, starting on the title's line (#2346). They are
siblings of the row's open button, not inside it, so a press answers without opening the conversation. Each label is
the choice as asked; a choice description is its hover and keyboard focus Tooltip, and the accessible name adds the
conversation, as in **Two rows (answer Weekly report) / 두 줄 (주간 보고에 답하기)**. A pointer press keeps the focus
where it was, such as the document being edited; Enter or Space on a choice moves focus to the row afterwards, or to
the next row if it left the list, unless the user moved focus out of the roster while waiting. While the answer is on its way the row's choices are disabled. Other waiting rows
open the conversation to answer, as before. The open conversation's selection surface continues under its choices.
[Answering from the roster](main-agent-v1.md#질문과-사용량).

Korean captures with sample conversations show [1920px light](assets/assistant-roster-2351/after-1920-light.png),
[1440px light](assets/assistant-roster-2351/after-1440-light.png), [1440px dark](assets/assistant-roster-2351/after-1440-dark.png),
the [Assistant item's mark with the Sidebar closed](assets/assistant-roster-2351/after-1440-closed.png),
the [Explorer view](assets/assistant-roster-2351/after-1440-explorer.png) and the
[640px dark overlay](assets/assistant-roster-2351/after-640-dark.png). Rows with choices:
[1920px light](assets/assistant-roster-answer-2346/1920-light.png), [1440px dark](assets/assistant-roster-answer-2346/1440-dark.png),
[four wrapped choices at the narrowest Sidebar](assets/assistant-roster-answer-2346/1440-dark-min-sidebar.png),
[the roster with the open conversation's row](assets/assistant-roster-answer-2346/1440-light-roster.png) and
[a refused answer](assets/assistant-roster-answer-2346/1440-light-refused.png).

## Assistant conversation tabs (#2349)

A conversation can also open as a tab of an editor group, beside a document or another conversation. **Open as tab /
탭으로 열기** and **Open to the side / 옆에 열기** are in the roster row's `⋯` and context menu and in the Assistant
panel's **More actions / 더 많은 작업** `⋯`. Open as tab uses the focused group, or selects the conversation's tab if it
already has one; Open to the side places it in the other group, creating the right group, and is disabled where
[Open to the right](#two-editor-groups-488) is (no room for two groups, or full screen). Opening the panel's
conversation as a tab leaves the panel on a new conversation, so one conversation shows in one place per window.
Choosing a conversation that has a tab from the roster, history, quick switch or a notification's **Open
conversation** selects that tab and focuses its message box; the others open in the panel as before.

The tab shows the conversation name, renamed with the conversation, and in place of a file icon the roster's state
mark (waiting, working, failed, finished unseen); a quiet conversation shows a message icon. The accessible name adds
the state, as in **Weekly report, Working… / 주간 보고 정리, 작업 중…**. A tab is never unsaved, so the dot
after the name stays empty. Conversation tabs take part in the tab row like other tabs: selection, Close and the
range Close commands, Ctrl+W, [Reopen closed tab](#reopen-closed-tab-2040), Open to the right, Move to other group,
drag between groups and [full screen](#tab-full-screen-2037). They have no Move to new window. Closing one never
asks: a turn in progress keeps going on the Host and stays in the roster. Reopen closed tab opens the conversation
again as a tab of the focused group, with the unsent text the tab had; its attached files and images are not kept.
When the conversation is open in a tab again, Reopen closed tab selects that tab and puts the text into its composer
only while the composer is empty; otherwise the text stays in the history below the next record, so the next Reopen
closed tab opens that record. When the panel shows the conversation, it moves to the reopened tab with the text.
Conversation tabs live for the page; Reload does not restore them.

The tab holds one conversation view, as the panel does: the panel's context line, transcript, composer and choices,
questions and errors. The context line, transcript and composer keep to the document column width (`--layout-content-width`) in a wide group and use the
group width below it. For the active file and context line, see [Conversation tabs](main-agent-v1.md#대화-탭-2349).
Add to chat from the Explorer or a tab goes to the visible conversation tab that had the focus more recently than the
panel, otherwise to the panel. With the focus in a conversation tab, a result opens as it does from a document tab
([Result opening](main-agent-v1.md#결과물-자동-열기-2327)).

Korean captures with sample conversations, at 1920×1080 and 1440px in light and dark: a document and a conversation
side by side ([1920 light](assets/assistant-tabs-2349/document-beside-1920-light.png), [1920 dark](assets/assistant-tabs-2349/document-beside-1920-dark.png),
[1440 light](assets/assistant-tabs-2349/document-beside-1440-light.png), [1440 dark](assets/assistant-tabs-2349/document-beside-1440-dark.png)),
two conversations ([1920 light](assets/assistant-tabs-2349/two-conversations-1920-light.png), [1920 dark](assets/assistant-tabs-2349/two-conversations-1920-dark.png),
[1440 light](assets/assistant-tabs-2349/two-conversations-1440-light.png), [1440 dark](assets/assistant-tabs-2349/two-conversations-1440-dark.png)),
one wide tab ([1920 light](assets/assistant-tabs-2349/wide-tab-1920-light.png), [1920 dark](assets/assistant-tabs-2349/wide-tab-1920-dark.png),
[1440 light](assets/assistant-tabs-2349/wide-tab-1440-light.png), [1440 dark](assets/assistant-tabs-2349/wide-tab-1440-dark.png)),
the tab row's waiting and working marks ([1920 light](assets/assistant-tabs-2349/tab-status-1920-light.png), [1920 dark](assets/assistant-tabs-2349/tab-status-1920-dark.png),
[1440 light](assets/assistant-tabs-2349/tab-status-1440-light.png), [1440 dark](assets/assistant-tabs-2349/tab-status-1440-dark.png)),
the roster row menu ([1920 light](assets/assistant-tabs-2349/row-menu-1920-light.png), [1920 dark](assets/assistant-tabs-2349/row-menu-1920-dark.png),
[1440 light](assets/assistant-tabs-2349/row-menu-1440-light.png), [1440 dark](assets/assistant-tabs-2349/row-menu-1440-dark.png)),
the panel's More actions menu ([1920 light](assets/assistant-tabs-2349/panel-menu-1920-light.png), [1920 dark](assets/assistant-tabs-2349/panel-menu-1920-dark.png),
[1440 light](assets/assistant-tabs-2349/panel-menu-1440-light.png), [1440 dark](assets/assistant-tabs-2349/panel-menu-1440-dark.png))
and a conversation tab at [640px dark](assets/assistant-tabs-2349/narrow-640-dark.png).

## Narrow Explorer overlay (#1455)

Explorer and Assistant use the existing 1100px Assistant boundary through the shared
Adjustable value `--layout-navigation-overlay-breakpoint` in `styles/tokens.css`.
This preserves their existing wide docking at 1440px without adding another breakpoint;
the Document panel retains its independent 89rem boundary. Below 1100px Explorer
starts collapsed, including on reload and every transition from a wide window. Opening
it overlays the document beside the Activity bar, from the title strip to the bottom, with the
[shared Sidebar width and resize bounds](editor-layout-rules-v1.md#alignment-and-ownership), surface and shadow. The document keeps all space beside the 72px Activity bar (568px at
the minimum 640px window); Explorer expansion consumes no extra document width.

File activation (including PDF), task navigation (Workflows, plugin details, sources and plugin screens), outside pointer and Escape dismiss the
overlay; Escape inside Explorer returns focus to the Activity bar Explorer item (inside the Assistant roster,
to the Assistant item, and inside Plugins, to the Plugins item), and an Activity bar item used to dismiss it keeps its focus. Activity bar pointer use is not outside. A subsequently activated document or outside
control may take focus through its normal action. Portalled menus, dialogs and the
Explorer name input dismiss first, keeping their return targets visible.
The tree stays mounted; folder expansion and scroll state remain. Wide-window user
collapse/expand choices survive narrow-window use; overlay choices do not replace them.
Both navigation overlays reuse z-index 4; the later-painted right Document panel wins
any overlap. At 640px their default widths leave both usable. Assistant remains modal
above them at z-index 20. It makes the covered shell inert and keeps the two title actions in the keyboard focus loop. No new Host operation,
document meaning or CLI interaction is introduced.

## 활성 Host 실행 계정 (#1199)

다른 PC의 Host 접속은 지원하지 않는다. 같은 PC의 공유 daemon·수동 다시 연결, CLI `--host`와 개발·검사용 독립 HTTP Host는 유지한다. 세션·작업은 시작 시점의 client를 유지하며 탭·기억·복구는 Host가 반환한 path로 식별한다. [저장 형식 계약](editing-session-save-v1.md#단일-연결의-기억복구-형식-1595-pr-3)을 따른다.

작업 막대 아래 묶음의 [서비스 버튼](#background-service-2869)은 단일 연결의 상태를 나타낸다. 여러 Host의 라벨·Local 탭 배지는 표시하지 않는다. 관측 대상은 같은 PC의 로컬 Host다. Host 선택기는 제공하지 않는다.

Desktop의 로컬 Host 상태도 관측 완료 5초 뒤 읽기 전용 health/capability 검사를 반복한다(#1487). 시작 시 한 번 실패한 관측이 계속 남지 않으며, 다음 성공에서 상태·실행 계정을 복원한다. 연결된 창과 앱은 각각 배경 확인이 한 번 시간 초과하면 연결을 유지하고, 연속 두 번이면 끊김과 이유를 표시한다. 성공하면 횟수를 초기화한다. 첫 연결·수동 다시 연결의 실패와 시간 초과 외의 오류는 즉시 알린다. daemon 탐색·spawn·수동 다시 연결과 별개의 상태 관측이며 상세 계약은 [Desktop distribution](desktop-distribution-v1.md)을 따른다.

연결됨 상태의 점은 정상 의미 색(`--id-color-success`)을 쓴다. 서비스 버튼의 표시와 서비스 카드의 HostStatus는 같은 판정과 이름을 쓴다. 연결된 Host의 실행 계정(`identity.runAs`)은 브라우저의 서비스 카드에 보이며, 연결되지 않거나 계정이 없으면 계정을 확인할 수 없다고 적는다. 설명은 Desktop 설정 정보의 로컬 백그라운드 서비스 절에 실행 계정 사실 행으로 둔다. 한국어 명칭은 **실행 계정**, 설명은 “이 Host의 파일 작업과 비서 실행은 이 계정 권한으로 수행됩니다”이다. Host는 접속자 신원을 제공하지 않는다. Desktop이 자기 로그인 사용자를 조회해 이 행에 이름을 더하는 규칙은 [로그인 사용자](#로그인-사용자-2795)를 따른다.

단일 연결 화면 캡처: [설정](assets/single-host-connection/after-settings.png), [비서](assets/single-host-connection/after-assistant.png).

### 로그인 사용자 (#2795)

Desktop은 Windows 도메인에 로그인한 사용자를 [사용자 버튼과 카드](#user-button-2797), 시작 화면, 설정의 정보에 보인다. 정보는 사용자를 먼저 보인다. 순서는 사용자(이름·부서·직책·이메일), 로컬 백그라운드 서비스, 앱(플러그인 SDK, Windows 시작, CLI)이다. 값이 없는 항목은 줄을 만들지 않는다. 조회 방법과 캐시·로그는 [Desktop 계약](desktop-distribution-v1.md#signed-in-user-2795)이 소유한다.

- 앱을 켜고 창과 기억한 탭이 준비된 뒤 한 번 조회한다. 시작과 문서 복원은 답을 기다리지 않는다. 찾지 못했으면 정보를 열 때 다시 조회한다. 0.2초 안에 답이 없으면 정보의 사용자 자리에 ‘불러오는 중…’을 두며 다른 줄은 바로 조작할 수 있다.
- 시작 화면에는 이름을 넣은 인사말과 사용자 카드를 여는 원을 둔다. 직책과 부서는 카드를 열면 볼 수 있다. 문서를 열면 설정의 정보에서 확인한다.
- 정보의 사용자 묶음에서 **시작 화면 인사말**을 이름(기본)·성·사람 모양 중에 고른다. 이름과 성은 [원 안의 글자](desktop-distribution-v1.md#signed-in-user-2795)를 정한다. 사람 모양은 원과 이름을 모두 숨긴다. 이 기기에 선택을 기억하고 열린 창에 바로 반영한다.
- 로컬 계정, 도메인에 가입하지 않은 PC, 조회 실패에서는 시작 화면에 이름 없는 문장을 보인다. 실패 알림은 띄우지 않는다.
- 실행 계정 행은 조회한 계정과 Host의 `identity.runAs`가 대소문자를 무시하고 같을 때만 `이름 · 직책 · 부서`를 보이고 계정 원문을 보조 글씨로 함께 둔다. 이 행은 파일 권한의 주체를 뜻하므로 다르면 계정만 표시한다.

합성 Desktop 브리지와 지어낸 사용자로 확인한 [시작 화면 인사말 설정](assets/greeting-2872/after-settings.png), [불러오는 중](assets/settings-about-updates-2795/about-pending-1440-light.png), [사용자 없음](assets/settings-about-updates-2795/about-none-1440-light.png), [업데이트](assets/update-changes-3096/settings-1440.png).

## Document read lifetime and Host isolation (#1243)

Explicit Open is owned by App per destination group with its captured HostClient and path.
It does not acquire the window operation lock or disable other tabs' navigation, Open or Save.
The destination group's status reports Opening until the read finishes or is cancelled, instead of
leaving the previous document's Ready status visible. An in-flight session Save/Source/asset operation
retains its own status priority. This presentation does not acquire a group navigation or Save lock.
When all notification producers have been removed, the notification center clears its live-region
announcement too; a completed or cancelled Open leaves no obsolete progress announcement.
Selecting a tab, opening another document in that group, closing its tab, or choosing Cancel
in the existing notification cancels the pending Open. A superseded response cannot admit a tab.
File rename/delete invalidates pending Open on the same Host and path before any asynchronous work,
including descendant paths for a folder target. Different tabs retain their independent sessions.
A failed or uncertain mutation does not revive an invalidated read; opening again is explicit.
Document GET and its bibliography read share a 15-second timeout and AbortSignal.
Mounted native/text sessions cancel their reads on disposal; startup restoration cancels on effect cleanup.
Save remains session-owned, never automatically retries, preserves uncertain acknowledgements,
and keeps input entered after submission unsaved. The opening HostClient remains fixed for the session.

## Read-only PDF tabs (#1337)

Explorer activation of a `.pdf` opens a read-only task tab identified by path. Reopening activates the existing tab. It uses DocumentTabs close, grouping and Host work accounting, without document admission, drafts, Save or startup tab restoration. The tab owns its fetch, pdf.js document and worker lifetime; closing aborts the fetch and destroys the document/worker. The tab row and Command Center can choose a [highlight set](#highlight-sets-2020) for the PDF.

The first viewer supports vertical scrolling, zoom buttons, Ctrl+wheel, fit width, current/total pages, page-number navigation (Enter or field exit commits a changed page number, leaving it unchanged or empty restores the current page number without scrolling), and text selection/copy. Only pages within 800px of the viewport render canvas/text; inactive tabs release their rendered surfaces. Each canvas dimension is bounded to 4096 pixels with DPR at most 2. Paper stays white in dark mode; the surrounding surface follows theme. Unavailable/damaged/over-25-MiB files and password PDFs show fixed localized notices.

Upstream viewer CSS is scoped to the PDF viewer to avoid changing the app shell. The app bundles pdfjs-dist 6.5.438 and a same-origin worker, CMaps, standard fonts and JavaScript image-decoder fallback assets. The library uses no eval compiler; WASM and XFA are disabled. Only canvas and TextLayer APIs are used: no scripting manager, annotation/form layer, link service, printing, search, thumbnails or editing. CSP and Electron webPreferences are unchanged. This Editor-only reading interaction adds no CLI command; byte delivery extends the existing Host preview API.

## Web tabs (#3032)

In the main Desktop window the general command center lists HTTP(S) URLs with a scheme first.
An address without a scheme follows existing matches. When there are none, Enter opens it directly.
**Open web page** / **웹 페이지 열기** opens a new tab with focus in the address field.
A nonempty general query also matches favorite and recent titles and URLs in **Web page**.
These use the same word and Korean keyboard matching, with their own fallback so they do not
displace existing document or command matches. An open tab takes precedence over a saved
result for the same full URL, including when searching by the favorite’s custom name. The center
never offers a Google search. The browser Editor and detached windows have no web tabs.

The address field and command center share address recognition. HTTP(S) URLs keep their scheme.
Bare domain names default to HTTPS, localhost and IP addresses to HTTP. Names ending in a
supported text file extension, .hwp or .hwpx are not bare domains. Only the address field
submits other words, including ambiguous filenames and versions, to Google. Windows paths, file
URLs and unsupported schemes stay in the field with a local explanation. URL credentials are
stripped. Navigation preserves a nonblank address draft. Leaving a blank field or pressing Escape
restores the current address. Typing, including during composition, suggests up to six
title or URL matches, favorites first and then recent visits. Focus alone and queries without
matches show no list. The initial selection keeps the ordinary navigation or Google search.
Use Up/Down and Enter or click a result. Escape dismisses suggestions before reverting the
address. Enter and arrow keys belong to the IME during composition.

The star between the address and **Open in browser** toggles a favorite across tabs without
confirmation. It is disabled on empty, loading and failed pages. The new tab lists all favorites
in insertion order and then the eight newest non-favorite visits. Each row opens in place and
shows the site icon or globe, title and host. Tab reaches the list from the address. The lists
scroll together under the toolbar. With no favorites a hint explains the star. An empty recent
section is hidden. The row menu and right-click offer Rename or Remove for favorites, and Add
to favorites or Remove for visits. Clear all removes visits immediately and keeps favorites.

The [local lists](editing-session-save-v1.md) identify pages by normalized full HTTP(S) URL
without credentials. Only completed, displayed pages enter the latest 100 distinct visits.
Redirects contribute their final URL. Same-document address changes count by URL and later
title or icon changes update the row without restoring cleared visits. Popups are excluded.

The tab shows the page title or host, site icon or globe, and a spinner while loading. Reloading
keeps an unchanged page title and site icon once loading finishes, also after a failed load. The toolbar
provides back/forward (Alt+Left/Right), reload (Ctrl+R or F5) or stop, address (Ctrl+L), and open in
the default browser. A connection failure, refused address or certificate error appears in the page
area. Tab moves from the toolbar into the page. The page handles Shift+Tab. Ctrl+L returns
focus to the address field. Shell shortcuts
retain priority, including full screen, the command center, Assistant, close and Save. Save does
nothing in a web tab. Page editing and ordinary typing stay with the site.

Ctrl+F opens **Find in page** / **페이지에서 찾기**, even when the page uses that key. This row sits
under the address and shortens the page, because a bar over the page would replace it with a still
image. It has the field, count, buttons and keys of [Find in document](#find-in-document-1982),
without Replace. Ctrl+F in an open row selects its text. F3 also works while the page has focus.
Following a link keeps the row and searches the new page once it has loaded. Each tab keeps its own
search. Esc or Close clears the highlights and returns focus to the page. The row does not open
on a blank or failed page. A row that is already open shows no count there.

A page can open a window within 5 seconds of a press in it, one per press. A link or `window.open`
without a size opens a web tab directly to the right and selects it. Middle-click and Ctrl+click
open it there in the background. When a page closes the selected tab it was opened in, the tab that
opened it is selected again. A window that the page gives a size or shape, such as a sign-in, opens
as a popup over the main window. Its title starts with the current site's host, followed by the page
title or a load failure. Popups close with their tab, and when the main window closes, hides to
the tray or reloads. Minimizing it keeps them. While the main window is hidden or minimized, a page
cannot open a tab or popup. There is no limit on the number of web tabs.

Web tabs participate in tab ordering, split groups and full screen. They stay in the main window,
keep their page while hidden and share [tab navigation memory](editing-session-save-v1.md#tab-navigation-memory-383)
with documents. Restart and **Reopen closed tab** open the address without back/forward history.
Restored tabs show the host until first viewed. Blank tabs and popups are excluded. Closing a tab
from the page itself leaves the ten-entry close history alone.

In **Saving & recovery**, **Web tab sign-in data** / **웹 탭 로그인 정보** offers **Clear all…**.
After confirmation the app signs out of all web sites, closes popups and reloads open pages.
Favorites and recent visits remain in the Editor profile.
The confirmation stays open with an error if removal cannot be confirmed.

| Korean Desktop, 1440 × 900 | Light | Dark |
| --- | --- | --- |
| Saving & recovery | [Light](assets/web-tabs-3032/settings-1440-light.png) | [Dark](assets/web-tabs-3032/settings-1440-dark.png) |
| Clear sign-in data | [Light](assets/web-tabs-3032/clear-1440-light.png) | [Dark](assets/web-tabs-3032/clear-1440-dark.png) |
| Edit link | [Light](assets/web-tabs-3032/edit-1440-light.png) | [Dark](assets/web-tabs-3032/edit-1440-dark.png) |
| Read link | [Light](assets/web-tabs-3032/read-1440-light.png) | [Dark](assets/web-tabs-3032/read-1440-dark.png) |
| Restored tabs | [Light](assets/web-tabs-3032/restore-1440-light.png) | [Dark](assets/web-tabs-3032/restore-1440-dark.png) |

Menus and popovers outside the page leave it live. Focusing or pressing the page dismisses
them and keeps focus on the page. While a shell overlay covers the page, the shell displays a still image in memory, or the page
background if capture fails. The page keeps running. Pressing the still dismisses transient surfaces
without clicking through. Automatic alerts fold into the bell and keep their entries. The live page
resizes with docked panels as their edges are dragged. For a panel slide or a split divider preview,
the shell gives the still image time to paint before hiding the page. Tab drags immediately give
the shell the drop area. The full-screen bell
has room beside the page. See [Desktop isolation](desktop-distribution-v1.md#web-tab-isolation-3032).

| Korean Desktop (#3069) | Light | Dark |
| --- | --- | --- |
| New tab, 1440 × 900 | [Favorites and recent visits](assets/web-favorites-3069/light.png) | [Favorites and recent visits](assets/web-favorites-3069/dark.png) |
| New tab, 640 × 900 | [Light](assets/web-favorites-3069/small.png) | [Dark](assets/web-favorites-3069/small-dark.png) |

[Star](assets/web-favorites-3069/star.png) · [Suggestions](assets/web-favorites-3069/suggest.png) ·
[Command center](assets/web-favorites-3069/center.png) · [Split](assets/web-favorites-3069/split.png) ·
[1920 × 1080](assets/web-favorites-3069/wide.png)

| Desktop | Light | Dark |
| --- | --- | --- |
| 1440 × 900 | [Document](assets/web-tabs-3032/before.png) · [Web](assets/web-tabs-3032/normal.png) · [Split](assets/web-tabs-3032/split.png) · [Find](assets/web-tabs-3032/find.png) · [Find in split](assets/web-tabs-3032/find-split.png) | [Web](assets/web-tabs-3032/normal-dark.png) · [Split](assets/web-tabs-3032/split-dark.png) · [Find](assets/web-tabs-3032/find-dark.png) · [Find in split](assets/web-tabs-3032/find-split-dark.png) |
| 1920 × 1080 | [Web](assets/web-tabs-3032/normal-1920.png) · [Split](assets/web-tabs-3032/split-1920.png) · [Find](assets/web-tabs-3032/find-1920.png) | [Web](assets/web-tabs-3032/normal-1920-dark.png) · [Split](assets/web-tabs-3032/split-1920-dark.png) |
| 640 × 900 | [Web](assets/web-tabs-3032/narrow.png) · [Find](assets/web-tabs-3032/find-narrow.png) | [Web](assets/web-tabs-3032/narrow-dark.png) · [Find](assets/web-tabs-3032/find-narrow-dark.png) |

[Tab menu](assets/web-tabs-3032/menu.png) · [Command center](assets/web-tabs-3032/center.png) ·
[Alert](assets/web-tabs-3032/error.png) · [Connection failure](assets/web-tabs-3032/failed.png) ·
[Empty favorites](assets/web-tabs-3032/blank.png) · [No matches](assets/web-tabs-3032/find-none.png) ·
[Sign-in popup](assets/web-tabs-3032/popup.png)

## Read-only HTML tabs (#2115)

Explorer, Command Center, file links and assistant results open `.html` and `.htm` in an ordinary task tab. A file directly at a drive, UNC share or POSIX root opens no tab. The notification asks the user to move it into a folder and open it again. A Host access refusal on an HTML link reports the location restriction. Opening the same path selects that tab. The shared tab menu provides Reload, Open in browser and View full screen. The [title strip toggle](#tab-full-screen-2037) enters and exits full screen and stays visible in both modes. The frame keeps its state while hidden, so audio and timers can continue. A detected change to the entry file reloads it, through the Explorer's folder polling inside favorites and otherwise when the window becomes active again. Reload also refreshes its local resources. The tab fixes the base for the Host's hidden-name and link checks until it closes. It uses the containing favorite if present and otherwise the HTML file's own directory. Removing that folder from favorites or opening an ancestor that absorbs it leaves the tab, its preview address, Reload, Open in browser and scope renewal unchanged. Closing the tab releases its preview scope. Reopening a closed tab chooses the base again by the same rule. HTML has no startup tab restoration, editing, Save or recovery record.

The iframe executes scripts, loads network and relative resources, and permits forms, browser popups and downloads within browser policy. Local HTML links can navigate the frame. Markdown links do not open the Litzio editor. The static server accepts GET and HEAD. External HTTP(S) popups go to the system browser in Desktop. Script-created blank popups, cross-origin JavaScript dialogs and Desktop viewer-specific find or zoom are unavailable. Standard browser find and zoom remain browser-owned. The frame uses the authored document's styles. [Host isolation and storage](filesystem-host-boundary-v1.md#active-html-preview-2115).

Reference captures use a synthetic converter report with a CDN font and chart library. Browser [1920 light](assets/2115-html-preview/browser-1920-light.png), [1920 dark](assets/2115-html-preview/browser-1920-dark.png), [1440 light](assets/2115-html-preview/browser-1440-light.png), [1440 dark](assets/2115-html-preview/browser-1440-dark.png), [relative CSS and SVG](assets/2115-html-preview/browser-relative-assets.png), and [uninstalled Windows package](assets/2115-html-preview/desktop-unpacked.png).

# Table interaction v1

- Status: Implemented
- Whole-table tools: upper Properties and metadata; deletion through the block menu ([contract](#whole-table-tools-793)).
- Property-entry update: 2026-10-27 (#557: shared selection/Enter/double-click and explicit property drafts; see [Continuous editing](document-editing-v1.md#continuous-editing)).
- Last verified: 2026-11-16 — 현재 계약·코드와 삭제된 기능의 잔재를 정적으로 대조했다. 제품·브라우저·Desktop·AI 실행 재검증 없음.
- Related: [Continuous editing](document-editing-v1.md), [Table caption and label](table-caption-v1.md).

Numbered tables display their Core number even on an empty caption surface
(`Table N.` by default). Caption and Label changes retain that number. A simple table
with no remaining metadata saves as a bare pipe grid under the
[table format contract](table-caption-v1.md).

- Scope: active-cell outline, matching row/column handles and a contextual menu on existing Markdown tables.
- Reuse the Editor table commands and Core save operations. Handles and selection indicators are UI only; they never enter Markdown or document attributes.
- Row/column handles address a specific row/column independently of caret focus. The first row remains the header; the last column cannot be deleted.
- Add rows or columns from the row/column handle menus or the cell context menu. The handle menus also offer move, delete and column alignment commands. There is no whole-table menu: Properties opens label and number, and table deletion uses the block menu or Delete/Backspace on the selected table.
- Row/column/table menus use the [unified action rows](editor-ux-shell-v1.md#unified-action-menus-516): action-specific 16px line icons, labels and group separators, with danger-token text/icons and enabled danger hover on deletion. Existing explicit targets, disabled restrictions, keyboard focus and deletion paths remain unchanged.
- Explicit table deletion (block-menu Delete, and Delete/Backspace on a selected table node) takes effect without confirmation. The existing MessageArea shows `Table deleted` / `표를 삭제했습니다` with `Undo` / `되돌리기`, politely announced without taking editor focus. Its action runs the same editor Undo as Ctrl+Z, restoring the complete table, caption, notes and label in one history step and returning editor focus.
- The deletion notice and action expire on the next document change (including typing, keyboard Undo/Redo or an appended transaction such as deferred endnote placement), Save, Reload, Source preview request start, tab switch or the existing five-second temporary-notice timeout. Source revokes the action before its request is pending, so it cannot change a hidden Visual document or outlive the Markdown snapshot; returning to Visual does not revive it. A stale action cannot undo a newer edit or another tab. Further typing starts a separate history step. Deleting a referenced table uses this deletion notice; the existing unresolved reference display remains until Undo restores the table. Other block deletion notices are unchanged.
- Keep the native engine caret, history and Tab navigation. One structural action is one undo step; after adding, focus moves into the new cell.
- Ctrl/Cmd+A first selects the current cell's inline content; a consecutive second press selects the document. Empty cells stay local on the first press. See [scoped selection](document-editing-v1.md#select-all-within-an-editing-surface-723). Already complete nonempty cell selections expand immediately; the shared expansion policy switch can keep selection local (#751).
- A [complex table](table-caption-v1.md#complex-tables-2015) (merged cells, several header rows or cell blocks) has no row or column handles and no row, column or column alignment commands; Tab in its last cell leaves the table. ArrowDown/ArrowUp follow the grid as it is laid out with merged cells.
- Tab in the last cell of an editable table appends a row and focuses its first cell using the same Add row below command and Core Save path. Shift+Tab in the first cell still enters preceding prose; Enter leaves the table; Shift+Enter inserts a hard break at the cell caret; ArrowDown/ArrowUp on a cell's last/first visual line (or on a selected cell) moves to the same column of the next/previous row, keeping the caret's horizontal position where that cell has text there, otherwise its start/end. First-row ArrowUp leaves the table for the end of the textblock before it (keeping the horizontal position where possible) or reaches the native gap before a table that starts the document (#1481), never a side cell. Lines within a cell, Shift+Arrow and IME composition keep the native behavior (#1813); final-row ArrowDown enters the caption, including its always available empty input surface (#577). ArrowUp from the caption returns to the final grid cell. Tab does not act during IME composition or add rows in read-only tables.
- Editable tables reserve exactly the same content space as read-only tables (#1481). Hover alone never reveals tools. The caret inside a grid cell, or keyboard focus on this table's tools, reveals the matching row/column handles. An open menu keeps its target visible. The small visible faces sit on the top/left grid borders; actual pointer targets remain at least compact-control size. Horizontal scrolling uses an outside overlay; a row handle beside clipped content stays entirely outside the viewport. The column handle follows its column and hides when the column is offscreen. Scroll, resize and structural edits refresh measured geometry. A table more than 800px outside the document viewport is measured only as it approaches, keeping its native Tab stops; tool layout reads are batched before style writes (#1796).
- Existing native Tab order is retained, including every row/column entry point. Keyboard focus reveals that entry point without changing the engine caret. Column discovery scrolls its cell into view; Enter opens the existing explicit-target menu and Escape returns to the trigger. Hidden controls reject pointer input. Upper Properties and metadata remain outside horizontal scrolling. The block handle is named Move table block; row/column controls have localized Row/Column actions names and matching tooltips.
- Menu target emphasis is display-only: it is not row/column selection and changes neither the caret, clipboard nor command target. Actual row/column selection is not implemented. Revisit only when a concrete multi-cell selection/copy requirement arises; no custom selection engine is introduced.
- The grid supports one header row, rectangular cells and inline hard breaks. Multiple-cell selection, merging, spreadsheet formulas, resizing and cell blocks are outside the Editor table tools.
- Completion: pointer and keyboard operation; fixed header/last-column restrictions; focus-safe menu targets; Undo/Redo; Save/Reload with content, alignment, captions and labels retained; narrow-layout geometry.
- Verification: existing table command/unit tests, extended table-authoring browser regression, typecheck, production build and required CI.
- CLI and Editor use Core table operations. See [cell breaks and table notes](table-caption-v1.md#cell-breaks-and-table-notes-1973) for the matching commands. Handles and focus are Editor-only.

## Cell wrapping (#897)

Tables first fit the document width, wrapping prose within cells. Cells use
`overflow-wrap: break-word` to preserve ordinary word widths in intrinsic sizing.
The scroller is an inline-size container; a cell's intrinsic maximum is capped at
half that width (`--size-table-cell-intrinsic-max: 50cqi`), never below the adjustable 28px cell minimum (#901). This
bounds a long URL/identifier's claim while auto table layout still distributes
spare space. The two-column Korean/URL fixture fits at 1440/640px. Tables whose
word widths and cell minima cannot fit scroll locally with the existing fades.
Short number/name columns shrink to their word widths, leaving space for prose.
Table 1 fits at 640px with Explorer expanded while Transmission, Distribution and
each word of Generation Including DER stay intact. Empty cells retain a 28px
cell minimum with clickable padding. Several columns containing
very long unbroken strings can still require local scrolling; CSS cannot identify
which strings are natural words. No per-content classification is introduced. Editing and Read share this presentation. Row/column handles follow
measured cells, upper Properties and metadata remain outside horizontal scrolling.

### Verification and captures

Before product edits, the extended `table-authoring` assertion failed at 1440px:
NIST Table 1 overflowed by 3710px with a single text line; the URL fixture overflowed
by 1749px. Review then caught Transmission/Distribution splitting under `anywhere`;
the added glyph-range assertion failed at 1440px before this correction. Both tables
now fit at 1440px; Korean/URL still fits at 640px, and #901 now requires narrow Table 1 to fit with intact domain words in Edit and Read. The former
narrow fit assertion is replaced by these stronger word-preservation requirements;
the URL fit/cell-containment checks remain unchanged. Existing
many-column scrolling, handle alignment, keyboard commands and Save/Reload checks
remain active.
`quiet-document` again requires `break-word` in all inline code/math contexts.

Local checks: 33 targeted unit/fixture/token tests; Editor typecheck/build;
`table-authoring`, `table-cell-editing`, `layout-rules`, `quiet-document`;
docs and whitespace checks. Platform/packaging checks belong to CI.

See [cell wrapping in the read-only comparison](assets/table-wrap-897/after-1440-compare.png) and [Read mode](assets/table-wrap-897/after-640-read.png).

## Property entry (#557)

The number area of the metadata line selects the whole Table on single click, opens its
Label properties on double-click, and supports Enter on the engine's Table node selection.
The label chip opens the same properties directly on click or keyboard Enter/Space and
focuses Label (#847), matching Figure, Mermaid and Equation metadata. Properties and the
block menu's Properties item use the same form. Keyboard re-entry keeps the existing draft/error. The short Label/Number form shares
Figure's target-wide metadata popover (#791), including the complete table and caption,
inside the document content viewport. Done applies, Escape cancels and a valid outside
pointer click applies without returning focus to the table. Keyboard focus movement alone
keeps drafts; validation failure retains fields and errors. NumberField follows #776.
Cells and the directly editable caption keep ordinary text selection and navigation.
Save includes only applied content; keyboard Save retains metadata drafts.
See [Continuous editing](document-editing-v1.md#continuous-editing).

#1626 uses the shared metadata action edge: Done is first when the popup is below the table,
last when above. DOM/Tab order matches that placement; existing entry focus, Enter/shortcut,
Escape and caret return remain. Scroll/resize/group changes can choose a new side while
retaining the same draft field, focus and native selection.
See [shared actions](figure-authoring-v1.md#stable-metadata-actions-1626).

## Whole-table tools (#793)

Properties occupies the upper metadata row, outside `.table-scroll`, in the
[object tool row](ui-patterns-v1.md#p03-편집-진입) shared with Figure, Mermaid and Equation.
The table block menu offers Add table note alongside the existing table commands.
It adds a paragraph after the grid and caption and places the caret in it. Empty a note and press
Backspace to remove that paragraph. A blank draft has no persistent content. Notes use
the document’s table typography and appear in Read and plugin document views. Caption
and notes remain separately editable. The caption retains the computed table number.
External HTML paste retains cell `<br>` and refuses merged grids and multi-paragraph
cells. The block menu leads with Properties and provides Delete.

[Reading at 1440px](assets/table-notes-1973/1440-light.png) ·
[Reading at 1920×1080](assets/table-notes-1973/1920-light.png) ·
[Dark theme](assets/table-notes-1973/1440-dark.png) ·
[Editing a note](assets/table-notes-1973/editing-1440.png)

The compact-control-height number/label row is document content, retained in every display. The handles reserve no space in Edit or Read (#1481). Showing, hiding and opening tools never changes the document's height or width. Upper Properties shares the metadata row; grid handles use the outside overlay. Caption gaps and ordinary block margins remain unchanged. See the [editable table with a caption](assets/table-tools-1746/after.png).

Read-only displays (Read mode, DocumentView, comparisons and previews) keep the #1635 behavior: no tools or tool space, and the visible number/label row remains.

## Table deletion notice (#474)

For manual review, check that the notice and Undo are readable and fit the viewport.

| Language | Captures | Viewports |
| --- | --- | --- |
| English | [Wide](assets/table-delete-474/deleted-table-1280.png) / [Phone](assets/table-delete-474/deleted-table-375.png) | 1280×720 / 375×900 |
| Korean | [Wide](assets/table-delete-474/deleted-table-ko-1280.png) / [Phone](assets/table-delete-474/deleted-table-ko-375.png) | 1280×720 / 375×900 |

## Empty tables and Save

Core accepts a structurally valid table whose cells are all empty, including canonical
serialization and reparse. Empty cell content alone does not make a document invalid.

The Editor saves newly inserted and existing tables by the same rule, even when every cell is
empty, with or without a caption or label (#588). An empty table is authored structure and is
never silently omitted as a session placeholder. Save followed by Reload retains its rows,
columns, caption and label. Clearing cells after Save also remains saveable before Reload.

Verified on 2026-10-27 with Editor insertion/Save/reopen tests and the table-authoring browser
Save/Reload regression. Evidence: [Core table tests](../../packages/core/test/table.test.ts),
[Editor insertion tests](../../apps/editor/test/table-authoring.test.ts) and the insertion versus
existing-table branches of [Save collection](../../apps/editor/src/tiptap-edits.ts).

## Per-document table presentation (#902)

Table display choices are identified by document path; the default remains device-wide.

The table block menu includes the checkbox “This document’s tables: wrap long text”
(“이 문서의 표: 긴 텍스트 줄바꿈”), separated from document mutations in a View group.
The command center offers the same toggle with the current display value, including
Read and comparison tabs. The choice affects all tables at the document path on
this device; it never changes Markdown, dirty state or Undo history. Wrap is the
initial default (#897). Single line removes the intrinsic maximum and uses nowrap,
retaining local horizontal scroll, fades and measured handle positioning.

Settings → Appearance & language chooses the default for paths without remembered
choices. A choice equal to the default removes that path's override; changing the
default also removes matching overrides. Explicit overrides for other values stay.
Each save applies the change to the latest browser preferences. A document toggle
updates only its path, and a successful rename or move transfers the stored choice
from the old path to the new one. Other windows keep their live choices until reload.
Storage failure still permits live display choices for this page. No Core or CLI surface is needed for Editor-only presentation.

### Verification (#902)

Targeted shell/table-authoring/block-command unit tests (77), browser fixture tests
(9), workspace typecheck, Editor build, documentation and import-boundary checks
passed. Persistent Chrome browser scenarios: table-authoring, file-actions,
layout-rules and quiet-document. The existing scenarios cover
separate-document isolation, reopen persistence, clearing default-valued overrides,
Rename, both entry points, Undo independence, Read and comparison display. No test
assertions were relaxed. No Core/CLI or document-format changes.

Self-reviewed captures: [1440px single-line menu](assets/table-wrap-902/menu-1440-en.png),
[640px wrapped/checked menu](assets/table-wrap-902/menu-checked-640.png),
[640px Korean dark menu and scroll fade](assets/table-wrap-902/menu-640-ko.png),
[English command center](assets/table-wrap-902/center-1440-en.png),
[Korean command center](assets/table-wrap-902/center-640-ko.png),
[English Settings](assets/table-wrap-902/settings-1440-en.png) and
[Korean dark Settings](assets/table-wrap-902/settings-640-ko.png).
The original #897 default wrapping assertions still pass; these captures show the
added choices rather than claiming a change to that default geometry.

## Narrow prose columns (#901)

The shared minimum cell width is 28px; cell padding is 12px inline, reduced to the existing 8px spacing token when the table scroller is at most 30rem wide. This is a
view-only adjustment across Edit, Read and comparison. Single-line mode retains
nowrap and local scrolling. Many columns or long identifiers may still scroll.
No document format, Core operation or CLI surface changes.

Before the fix, the strengthened table-authoring regression reported 51px overflow
at 640px. It now requires both fixture tables to fit at 1440/640px, preserving
word-range and cell-containment checks.

| Width | Before | After |
| --- | --- | --- |
| 1440px | [PNG](assets/table-narrow-901/before-1440.png) | [PNG](assets/table-narrow-901/after-1440.png) |
| 640px | [PNG](assets/table-narrow-901/before-640.png) | [PNG](assets/table-narrow-901/after-640.png) |

Self-reviewed [640px Korean dark](assets/table-narrow-901/after-640-ko-dark.png)
retains centered row handles, cell padding, reachable upper controls and no
horizontal clipping. Local table-authoring, layout-rules and quiet-document
checks use persistent Chrome.

Linux CI initially exposed 2px remaining overflow with a 32px minimum. The final
minimum reuses the 28px compact-control token, retaining a clickable empty cell
without weakening the fit assertion.

A second Linux run showed the same 2px overflow despite the smaller minimum: the
remaining bound is the sum of intact word widths and padding. Narrow scrollers
(at most 30rem) therefore use 8px inline cell padding; wide tables retain 12px.
The empty-cell minimum stays 28px and ordinary words remain intact.

### Native selection boundary correction (#1481)

A separate zero-width, non-editable anchor inside the final table stopped native
Control+Shift+End without extending the engine selection. The unchanged
focus-caret scenario reproduced this on `4d585550`; both master `ef44d805` and
`12bfa649` passed. Reusing the existing table scroll element as the CSS anchor
removes that endpoint without changing the selection engine or keymap.

The focus-caret regression retains its original final-figure/final-table focus
race probes. Additional first-table and final-table fixtures enter shortcuts with
row/column tools visible and verify native Shift+Left/Right, Control+Shift+End/Home,
scoped then whole-document Control+A, Control+Home/End, the native gap before a
first table, movement between a caption and following prose, and ArrowDown out of
a final caption. Selection does not mutate the document; the existing trailing
prose operation remains one undoable change. The placement regression separately
retains settings expansion, panel/resize/scroll, actual edge bounds and pointer hits.

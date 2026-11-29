# Table caption and label v1


- Status: Implemented
- Last verified: 2026-11-26 — #2015 칸 글자 편집: 복잡한 표의 칸 문단·목록 항목 글자 편집과 블록 편집 저장, 뼈대 변경 거부를 Editor 단위 검사와 로컬 `table-cell-editing`·`document-view-editing`(production HTTP) 실행으로 확인했다. Desktop 실행 재검증 없음.
- Scope: Core table format, captions, notes, labels and their Editor/CLI interfaces. See [Table interaction](table-interaction-v1.md).

Ctrl/Cmd+A in the inline caption first selects only its content, excluding the
computed number; a consecutive second press selects the document. Empty captions
stay local on the first press. The shared [scoped selection contract](document-editing-v1.md#select-all-within-an-editing-surface-723)
also defines composition and history behavior (#723).

For the shared #751 policy, an already complete nonempty text selection expands
immediately. Disabling `EXPAND_SELECT_ALL_TO_DOCUMENT` keeps Ctrl/Cmd+A local;
node/read-only selections are retained. See the [selection contract](document-editing-v1.md#select-all-within-an-editing-surface-723).

Issues #94 / #584. Core owns `updateTableCaption`, table `updateLabel` and table numbering.
Unless explicitly unnumbered under the [shared number contract](heading-numbering-v1.md#fixed-numbers-720), every table receives an automatic number in document order or an authored fixed number, regardless of caption or Label.
A simple table with a caption, Label, notes, fixed number or explicit numbering visibility
uses a MyST `{table}` directive. Other simple tables use a bare GFM grid with a
space around cell content and no padding to equalize column widths. The separator
uses `---` in each column, with colons to preserve explicit alignment.
External MyST renderers number directives only, so a bare grid has a number in Core
and does not count toward MyST's directive numbering. Canonical writing uses the existing Markdown writer for the caption
and GFM grid, then verifies the complete semantic round-trip. The fingerprint treats only
the plain top-level table and its empty directive wrapper as equivalent; grid content,
rows/columns, alignment, caption, notes, Label and other fields remain checked. Cell paths remain
logical `[block,row,column]` regardless of the directive wrapper. No migration or alternate table kind is introduced.

Editor uses the existing single document state. Captions are edited directly below the
table, including formatting, links, inline math, cross-references and citations, with the
same inline controls as Figure captions and prose. A table owns its caption: moving or
deleting the table includes its caption, and Undo/Redo restores them together. ArrowDown
from the final grid row enters the caption; ArrowUp from its first line returns to the
last cell. Enter leaves the table. Emptying a caption removes its persistent content.

The grid-to-caption gap uses the same adjustable `--space-document-caption` as Figures
(#721). Native caption padding owns that gap; the inner caption adds no second margin.
Whole-table tools, row/column handles and horizontal scrolling follow
the [Table interaction contract](table-interaction-v1.md#whole-table-tools-793).

Every numbered empty caption surface shows its official `Table N.` and, while the selection is outside,
the input hint. Filling or
clearing the caption or Label never changes the table's kind or number, nor the numbers
of later tables. References to a retained Label therefore keep their number. Clearing a
Label retains reference text but makes references to that removed target unresolved.
The Editor uses Core numbering, without a separate prospective-number rule.

Open table properties through the [Table interaction entry points](table-interaction-v1.md#whole-table-tools-793). The properties form contains Label and Number; completion and draft protection follow
the [shared table popover contract](table-interaction-v1.md#property-entry-557). It preserves the live caption, including
edits made while properties are open. The inline caret surface is present below every
editable table, including after clearing and reopening. An empty surface shows the muted
italic hint `Enter a table caption…` / `표 캡션을 입력하세요…` when the selection is outside it.
Clicking the surface starts inline input and hides the hint. Clearing the text and moving
the selection away restores it. Opening alone creates neither dirty state nor Undo history.
Read-only captions retain existing content and official numbers, like Figure captions,
but omit the editable empty-input hint. Save omits empty caption content. Cell and row coordinates remain
unchanged. CLI and Editor share the Core read model and numbering rule.
Table properties expose Number after Label (#720), following the
[shared fixed-number Editor contract](heading-numbering-v1.md#fixed-numbers-720). Number-only drafts participate in unsaved-work protection.
Completion changes label and number in one engine transaction and Save replays Core
`updateEnumerator`. Escape keeps the applied value. Numbering warnings follow that shared contract.
The Editor table block holds a grid of rows, then exactly one caption, then the optional group of note paragraphs.
The block is the document block (path, label, number, block tools, move and delete). The grid holds only rows and
cells in the prosemirror-tables roles, so its TableMap reads it; the Editor does not install that library's editing
plugin (cell selection, grid repair, its Tab and paste handling), and every cell spans one row and one column.
A cell holds its content as blocks: one paragraph of inline content. A caret in a cell is in that paragraph, and
the cell keeps the keys, paste and composition rules of this contract and [Table interaction](table-interaction-v1.md).
The caption and notes are the grid's siblings and display below it at the grid's width
(before/after samples with identical pixels: [1440 light](assets/table-structure-2013/1440-light-tables.png) ·
[1440 dark](assets/table-structure-2013/1440-dark-tables.png) · [1440 scrolled wide table](assets/table-structure-2013/1440-light-wide-scrolled.png) ·
[640 table tools](assets/table-structure-2013/640-light-tools.png) · [640 scrolled wide table](assets/table-structure-2013/640-light-wide-scrolled.png) ·
[plugin document view](assets/table-structure-2013/document-view-saved-1440-light.png)). Native parsing and
replacement therefore retain the surface even when a range deletion removes everything
after the final cell while keeping the table. No repair transaction or Undo step is added.
Recovery requires that caption child in both checkpoints. The owner ended pre-#577
snapshot supplementation on 2026-10-29 (#705), following AGENTS.md's exclusion of
historical-data compatibility. Unsupported records follow the common refusal and
stored plaintext-copy path in [Editing session and Save](editing-session-save-v1.md).

Whole-table clipboard output retains the empty structural caption element in HTML, a `div` after the
grid's `<table>` inside the table block, and the existing trailing block separator (`\n\n`) in plain text.
Other programs that read this HTML show the caption and notes as paragraphs after the table, not as an
HTML table caption. The input hint and
generated number are never copied; canonical Save still omits empty caption content.
Changing `setEditable(false)` at runtime removes the hint; reenabling editing restores it,
when the selection is outside, without changing document content, dirty state or Undo history.
The shared Figure/Table rule follows ProseMirror selection, including keyboard and programmatic
selection, independently of DOM focus. The hint is generated with an empty accessibility
alternative; the caption retains its single accessible name. See [visual evidence](../reviews/editor-visual-language-history-2026-10-30.md#empty-caption-hints-698).

Backspace removes caption text through the normal editor history. At an empty caption's
start, further Backspace leaves the table and neighboring content unchanged. When a native
delete input's target range would empty the caption, the Editor uses that range in a
ProseMirror deletion transaction: native Chrome deletion had
removed the React-owned content wrapper, leaving its contentDOM detached and, for Figures,
the model out of sync. The same boundary applies to image, pending and Mermaid captions.
The `table-caption` browser scenario checks repeated Backspace, word deletion and cut for
each kind, including contentDOM, model, surrounding blocks, Undo/Redo and hint restoration.
Full-caption text replacement and composition commit/cancel share the
[Figure input boundary](figure-authoring-v1.md): a detached contentDOM is reported to
ProseMirror for final DOM reading and reconstruction, including after Escape cancellation.
The `caption-selection` regression checks DOM/model agreement and actual Save → Reload.

Triple-clicking anywhere on the caption line, including its generated number and blank
space after the text, selects only the caption's inline content (#724). Typing or deleting
then preserves the grid and neighboring blocks. The shared Figure/Table mousedown
handler prevents native selection from crossing contentDOM's caption boundary, while
retaining ProseMirror's text-click handling and ordinary drag selection. The
`caption-selection` browser scenario checks native triple clicks and subsequent input
at text, text-end, right-blank and number positions, including consecutive Figures,
Figure before table, table before paragraph, Mermaid and pending Figures.

The caption stays below the table. Its computed number follows the document's authored
Table reference template, retaining the existing `. ` separator; without a template,
`Table N. ` stays unchanged. Metadata and numbered properties accessible names share Core's
display text. [Caption number labels](heading-numbering-v1.md#caption-number-labels-462)
defines the intentional MyST difference, spaces, Undo/Redo, Save/Reload and CLI inspect.
The generated label is never written into caption Markdown.

Changing an existing non-empty label also retargets its same-document references through the shared
[Core-backed label rename](section-references-v1.md#editor) (#374). Caption/label and reference changes
share one Undo/Redo step and survive Save/Reload. Rich caption references and fragment links follow
renamed targets without losing their formatting. Clearing the label retains references as written.
Deleting a referenced target uses the [shared deletion feedback](section-references-v1.md#editor);
unresolved caption references use the same kind-neutral text as body reference chips.

The Editor caption uses the existing single-line InlineContent contract. Its reference
and citation NodeViews are the same ones used in the body, including computed numbers,
readiness, editing and navigation. MyST reads caption citations/endnotes before grid
cells even though the caption is visually below them; numbering follows that Core order.
No generated display text enters Markdown. Merged cells and extra directive
options other than Label (`name` / `label`), fixed number (`enumerator`) and numbering visibility
(`enumerated` / `numbered`) reject native admission. Visibility semantics follow the shared number contract. Only plain GFM and
the exact `{table}` directive are accepted; `{csv-table}`, `{list-table}` and other
table directives are refused regardless of caption, Label or options. Before lifting,
Core checks MyST's option map and refuses any VFile diagnostic within the table
directive's source range. The map alone is insufficient: some option names are dropped
before it is built. Thus duplicate/unknown-option diagnostics also prevent admission,
including for YAML options. No new table editor engine or persistence
architecture is introduced.

CLI: `litzio update-table-caption <file> --path <block> --text <caption>` (empty text removes it), or `--content <InlineContent JSON>`. `update-label` accepts tables; `inspect --format json` includes caption, label and computed table number.

`updateEnumerator` / CLI `update-enumerator` sets or clears the `{table}` enumerator.
Caption, label, cell and shape edits preserve it. A plain grid acquires the directive
wrapper when a fixed number is set. The [shared fixed-number rules](heading-numbering-v1.md#fixed-numbers-720)
define warning-only consistency checks. `{list-table}` and `{csv-table}` remain unsupported,
following the [#597 owner decision](https://github.com/litzio/litzio/issues/597).

No new CLI option is needed for #584: `format`, `insert-table`, caption/Label edits and
`apply-batch` already use the Core write path; `inspect` already projects Core numbers.
They report Core numbers for captionless, unlabeled tables in either source form.

Insertion (#280): `insert-table <file> --at <index|end> --cells <json> [--align <json>] [--caption <text> | --caption-content <InlineContent JSON>] [--label <label>]` composes Core `insertTable`, optional `updateTableCaption`, then `updateLabel` in one edit and one atomic file replacement. A label does not require a caption. The caption uses the existing single-line inline contract; label validation and collision refusal use `updateLabel` and the shared [label rules](section-references-v1.md#core), including implicit heading IDs. Any failure leaves the original bytes unchanged. `apply-batch` shares the options and accepts `"at": "end"`, resolved by Core before endnotes on the current step's snapshot.

Verification: existing Core/CLI contracts retain canonical round-trip and fail-closed
coverage. Editor grid-command coverage protects rich captions while rows/columns change,
and checks invalid duplicate captions. The `table-caption` browser scenario reproduces
#555 before the fix, then checks rich editing, Undo/Redo, Save/Reload, keyboard entry and
exit, shared selection/slash authoring, whole-table move/delete, removal and addition.
Existing table-authoring, table-cell-editing, cross-reference, property-drafts, citations,
recovery-structure and continuous-editing protect their interface-specific integrations.


## Cell code and math preservation (#622)

For plain grids and grids inside `{table}`, the canonical writer adds one backslash before every pipe in inline code and math
inside grid cells, including inside marks and links. The pinned MyST/markdown-it
table splitter removes exactly that one backslash before inline parsing, regardless
of how many backslashes already precede the pipe. Authored code/LaTeX strings must
therefore reload exactly, including existing backslashes; no `\vert` substitution
is performed. Math dollar and role forms share this rule. Captions and content
outside cells retain their existing serialization.

Local verification (2026-10-27): all 24 code/math preservation cases failed before
the writer fix and pass after it. Core 325/325, workspace typecheck, docs and
whitespace checks pass. Prose/caption output remains byte-identical in its regression.
The existing Host file-save regression also replaces its former pipe refusal with
an actual file write, native reopen and byte-identical second save, retaining all
malformed-input refusals. Editor 316/316, Editor typecheck and production build pass.

## Cell breaks and table notes (#1973)

A GFM cell uses literal `<br>` for an inline hard break. The spellings `<BR>`,
`<br/>`, `<br />` and tags with attributes are refused in native source. The writer
adds no space around a break. Adjacent authored spaces are content, subject to the
existing cell padding rule and the canonical round-trip check. Leading, trailing and
consecutive breaks are retained. Plain-string cell input maps LF, CRLF and CR to hard
breaks. Structured input uses `{"kind":"break"}` and keeps a physical newline out
of a text node. The caption remains a single line.

The paragraphs after the grid inside `{table}` are the table legend. Each paragraph
is a note and a blank source line separates adjacent notes. A directive-line caption
is optional. A paragraph that follows the grid belongs to the notes even when there
is no caption. Notes use paragraph inline content, including formatting, scripts,
math, links, cross-references and citations. Endnote references are excluded so the
table’s annotations do not participate in the document’s endnote sequence. An authored
marker such as `a.` stays literal text. Lists, figures and nested tables are refused
in the legend. Notes follow prose paragraph whitespace rules: canonical writing
removes leading ASCII indentation, and semantic edits remove blank-line tails.
A space-only tail follows the ordinary round-trip rule. Table numbering still
numbers the table as a whole.

```markdown
:::{table} Operating limits

| Setting | Value            |
| ------- | ---------------- |
| Output  | Nominal<br>Limit |

a. Nominal value.

b. Measured at full load.
:::
```

Core owns `insertTableNote`, `updateTableNote`, `removeTableNote` and
`moveTableNote`. The operations take the table path `[block]` and zero-based note
indices. CLI and `apply-batch` use `insert-table-note` and `update-table-note`
with `--path`, `--at` and `--text` or `--content`. `remove-table-note` takes
`--path` and `--at`. `move-table-note` takes `--path`, `--from` and `--to`.
`inspect --format json` returns `notes` on the table as an array of `InlineContent`
arrays. The same `notes` value is valid in structured document authoring. Row and
column edits preserve the notes. Moving, deleting or copying the table includes them.
The grid, caption and notes share one comparison block.

See [ADR-0023](../adr/0023-table-inline-breaks-and-notes.md) for the format decision.

## Complex tables (#2015)

[ADR-0024](../adr/0024-complex-tables.md) admits a `{table}` whose grid is the HTML subset
there: merged cells, several header rows, or paragraphs and lists in a cell. Native parsing reads
such a grid; one that fits a pipe grid (one header row, no merged cell, one paragraph per cell)
is read as the pipe table its canonical write produces. The read model gives a complex table
`grid: "complex"` and `headerRows`; each row holds only the cells that start in it, each with
`column`, `rowspan`, `colspan`, optional `align` and `blocks` (`{kind:"paragraph",content}` or
`{kind:"list",list}`). A cell path `[table,row,column]` names the column where the cell starts;
a covered position has no cell and an operation refuses it. A cell of one paragraph also gives
its `content`. `inspect --format json` and the SDK document read return the same grid.

Core `insertTable` and shared authoring (`kind: "table"`, `grid: "complex"`) take that grid as
input, CLI `insert-table --grid`. Authoring counts the expanded grid against the 500-row,
32-column and 8,000-position limits from the spans before any span is expanded, and counts
cell blocks in the block budget. `updateTableCell` (`--text`/`--content`) replaces a cell of one
paragraph; `updateTableCellBlocks` (`update-table-cell --blocks`) replaces a cell's blocks and
moves the table between the pipe and HTML grids as the grid requires. Row, column and column
alignment operations refuse a complex table without writing, in Core, CLI, `apply-batch` and
Host Save; table notes, caption, label and numbering keep working.

The document tab, the plugin document view and the comparison view show spans, paragraphs,
lists and numbers with the same renderer. A cell holds paragraphs and bullet or numbered lists;
paragraphs and lists in one cell are the cell's block padding apart. The document tab and the
plugin document view edit the text of a cell's paragraphs and list items in place, marks, links,
math, references and Shift+Enter line breaks included, and save each changed cell as its blocks
through the full Save. The grid and each cell's paragraphs and lists stay as they are: Enter
leaves the table, Backspace or Delete at a block boundary joins nothing, Tab moves between
cells (also from a list item, whose Tab and Shift+Tab nesting does not apply in a cell), and a change that would add, join or remove a cell block or list item, or change a span,
is refused as other unsupported changes are. A complex table has no row or column handles, and
Tab in its last cell leaves the table instead of adding a row, also when that cell starts with a
list; in a content-only view (the plugin document view) with nothing after the table, Tab follows
the browser's focus order instead of adding a paragraph. A simple table cannot gain merged cells or cell blocks in the Editor. Litzio's own clipboard
copies, cuts and pastes a whole complex table with its grid, caption, notes and number, and Save
inserts it as complex table input; merged cells in external HTML are still refused. Quick Save
leaves complex tables to the full Save.
Samples: [1440 light](assets/complex-tables-2015/1440-light-tables.png) · [1440 dark](assets/complex-tables-2015/1440-dark-tables.png) ·
[640](assets/complex-tables-2015/640-light-tables.png) · [caret in a cell](assets/complex-tables-2015/1440-light-caret.png) ·
[changes before saving](assets/complex-tables-2015/1440-light-comparison.png) ·
[plugin document view after editing two cells](assets/complex-tables-2015/document-view-1440-light.png) ([dark](assets/complex-tables-2015/document-view-1440-dark.png)).

## Shared caption gap (#721)

The former 44px came from the bottom tool reservation introduced in `86ad8f31`;
`f443766c` moved it into native caption padding. Reducing that padding alone would
put Edit/Table actions/Delete over the caption. The bottom tools now measure the
native table including its caption, with their reserved space after it. This retains
the existing below-table action bar rather than covering cells or
caption input. Row handles and horizontal-scroll geometry are unchanged.

The existing `table-caption` browser scenario compares real Table and image Figure
gaps at 1440/640px, both with the default token and an overridden shared value, and
checks caption/tool separation and containment. `table-authoring` checks bottom-tool
clearance alongside its existing explicit targets, selection, row/column operations,
horizontal scrolling (now at 640px), history and Save/Reload. `caption-selection`
retains #724 / PR #733's native triple-click and neighboring-content protection.

Same-state manual captures use baseline `a5c1c702` and the #721 working tree, the same
scratch `caption-placeholder/captions.md`, checkout-owned persistent Windows Chrome
profile and Vite origin `http://127.0.0.1:5721`. Both use light English UI, loaded
bundled fonts/images, DPR 1, 100% zoom, scroll top and a hovered table. The empty Table
and Figure captions show their retained number/hint and the bottom controls together.
Generated traces and logs stay under ignored `tmp/`.

| Viewport | Before | After |
| --- | --- | --- |
| 1440×1000 | [PNG](assets/table-caption-gap-721/before-1440.png) | [PNG](assets/table-caption-gap-721/after-1440.png) |
| 640×1000 | [PNG](assets/table-caption-gap-721/before-640.png) | [PNG](assets/table-caption-gap-721/after-640.png) |

## All-table numbering verification (#584)

Second review reproduced two remaining paths on `f76e027`: inherited option names
were absent from the map but present in VFile diagnostics, and CSV/list-table source
was accepted after its directive name was lifted away. Before this fix, 24 added Core
cases and 48 CLI command cases failed their refusal assertion. The revised source
admission passes Core 295/295 and CLI 129/129 (including subtests), workspace typecheck,
docs and whitespace. Refused CLI files keep their BOM, CRLF and exact bytes. Supported
Label spellings, optionless directives and GFM remain accepted and preserve their grids.
The existing internal CSV semantic round-trip and security-probe tests pass unchanged;
they are not public native admission tests. No local browser run was needed for this
Core-only fix; the complete PR CI remains required.

Independent review reproduced silent source-option loss on `f45ae18`. Before the fix,
all eight public Core refusal cases and all twelve CLI check/format cases failed:
captioned and captionless tables accepted `align`, `widths` and unknown options; Core
also accepted the YAML option spelling. MyST retains these in `mystDirective.options`,
so the parse boundary now carries unsupported options to the container before lifting.
Existing native field admission rejects that evidence; no source grammar is duplicated.
Both Label spellings and GFM column alignment retain their canonical round-trip.
Review-fix checks: Core 270/270, CLI 81/81 (including subtests), workspace typecheck,
docs and whitespace pass. CLI refusal preserves exact original file bytes.

Before implementation, the installed `myst-parser` 1.7.4 and `myst-transforms` 1.3.51
parsed and enumerated argumentless, nameless `{table}` directives without diagnostics.
Empty-cell, header-only and aligned rich grids retained their full semantic fingerprints.
Raw mixed GFM/directive input only numbers its directives in MyST; after Core canonical
writing all four tables are directives, and MyST and Core both report 1, 2, 3, 4.
MyST's visible-caption behavior is distinguished from official enumeration in
[Caption number labels](heading-numbering-v1.md#caption-number-labels-462).

The new Core regression failed before implementation at native admission of the empty
directive. It now checks input admission, numbering, rich grid preservation, idempotent
canonical output and caption/Label edits. Existing fingerprint tests additionally reject
changed content, row/column shape, alignment, caption, Label and unknown wrapper fields.
Existing CLI file-write/refusal and Editor schema/Save tests retain their exact data
assertions with the canonical directive spelling. Headerless CSV security-probe containers
retain the upstream writer; they are not admitted as native GFM grids.

Local checks: Core 261/261, CLI 68/68, Editor 297/297, workspace typecheck, Editor build,
docs/whitespace, and `table-caption`, `table-authoring`, `cross-reference`, `layout-rules`,
`quiet-document`. The first table-authoring run looked for its old `Table 1` reference;
failure state showed the correct `Table 2` after counting the preceding uncaptioned table.
Updated expectations retain exact source/grid assertions. The added caption-clear/Undo
checks read the official caption and reference number immediately, without polling.
After integrating master `0e1e30d` (PR #589 / #588), the Editor's new-empty-table Save
permission is retained. The merged table-authoring checks also verify that a completely
empty inserted table is saved as a directive, retains its grid on Reload and receives
`Table 1`, while the following table remains `Table 2`. Repeated Save is byte-identical.
The removal of Editor/Host empty-table refusals belongs to #588; this work adds only the
canonical-format and number assertions to that coverage.
Post-merge checks: Editor targets 110/110, `table-authoring` and `table-caption` browser
scenarios, workspace typecheck, Editor build and docs/whitespace all passed.

The first PR CI's external-HTML paste artifact showed a successful Save with the new
directive; its two expected Markdown strings still assumed plain GFM. They now include
the canonical wrapper. The exact Source/disk comparison and Reload structure equality
remain unchanged. Local `external-html-paste` passes after this expectation correction;
no timeout, retry or state-wait change was needed.
The next CI's table-cell-editing artifact passed editing, formatting, grid preservation
and Save/Reload; only its old GFM-to-following-paragraph regex failed. It now explicitly
requires the directive opener and closer around the same exact grid. Local
`table-cell-editing` passes; all other product CI jobs on that head had passed.

Manual captures compare baseline `586a9b61ac1d06dd0708466faead6717396bb74e` with this
change through `pnpm browser:test table-caption --screenshots`. Both use the same scratch
document, open tabs, preferences, scroll, loaded fonts, DPR 1 and 100% zoom on the same
checkout-owned Windows Chrome profile and Vite origin `http://127.0.0.1:5384`.
The narrow surface retains the number and input hint without horizontal overflow.
BadPasswordAttempts was 1 before the first browser launch and 3 during the initial checks;
the later post-merge browser checks started and ended at 0.
No local Edge or packaged Desktop run; platform coverage belongs to CI.

| Viewport | Before | After |
| --- | --- | --- |
| 1440×900 | [PNG](assets/table-numbering-584/before-1440.png) | [PNG](assets/table-numbering-584/after-1440.png) |
| 390×900 | [PNG](assets/table-numbering-584/before-390.png) | [PNG](assets/table-numbering-584/after-390.png) |

## Unnumbered tables (#1383)

Standard MyST `:enumerated: false` on the table directive suppresses its displayed number without changing caption, label or grid. Core caption/label operations, Editor copies and Save/Reload retain the option. Unnumbered tables do not advance automatic counters. Shared authoring and CLI `create --input` accept `enumerated:false` on table blocks. See the [shared number contract](heading-numbering-v1.md#fixed-numbers-720).

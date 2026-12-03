# Continuous document editing v1

- Status: Implemented
- Checklists: 2026-11-23 (#1893; `list-authoring` browser scenario: slash insert, Hangul composition, Enter/Tab/empty-item exit, click and Ctrl+Enter checks with Undo/Redo, real-clipboard cut and paste with checkboxes in the copied HTML, read-only, Ctrl+Shift+9/8, Save → reopen; `external-checklist-paste` checklist, empty-item and refusal cases; Editor unit tests).
- Last verified: 2026-11-16 — #1658: 표 속성·Figure inline caption을 구현과 기존 테스트에 정적으로 대조했다. 제품·브라우저·Desktop 실행 재검증 없음.
- Plain-text Markdown paste: 2026-11-20 (#1843; all-or-nothing Core reading tests and the `markdown-paste` browser scenario: structure, one Undo/Redo, Save → Reload, Ctrl+Shift+V, plain-text fallback, code, one-line places, endnotes, URLs, history and composition).
- Pasted label conflicts: 2026-11-20 (#1847; Core `assertPastedLabelsAvailable` tests and the `clipboard-label-paste` browser scenario: a Table copied in the same document, a Table label equal to a section or Equation label, an Equation taking a Table label and a label repeated within the paste are refused with the document and selection kept; plain text and external HTML still paste beside existing duplicate Table labels with one Undo; a Table after a paragraph moved between a section label and its heading pastes; a Table label equal to a heading's automatic ID pastes and Save refuses it; a Table or Equation followed by a heading with its ID, and a distinct Table label, paste and survive Save → Reload).
- Paragraph tail normalization: 2026-11-04 (#1107; native Shift+Enter → Save/Reload and path-only assistant-send browser regressions).
- Empty-title entry: 2026-10-30 (#786; small bilingual optional-title hint, preserved slot height and immediate title typography; document-title browser regression and [captures](figure-authoring-v1.md#empty-authoring-entry-786)).
- Engine upgrade: 2026-11-20 (#1827: Tiptap 3.34.0 and the `prosemirror-view@1.42.9` patch; `focus-caret`, `citation-authoring` and `document-title` with and without the patch on Windows Chrome).
- Native focus selection: 2026-10-26 (#542: restore the retained selection before the observer can accept Chromium's native focus caret; real-click Command center and held-check browser regressions. #502 remains separate).
- Selection-race scope: 2026-10-26 (#489: citation-form focus, closing Reload focus and empty-title pointer selection. The separate table selection investigation is #502. Per-scenario evidence and the #421/#416 boundary are recorded in the [test guide](../reviews/verification-history-2026-11.md#focus-and-selection-race-investigation-489)).
- Scope: Supported continuous editing and Core-backed persistence; [ADR-0001](../adr/0001-single-document-editor-architecture.md).

검증 이력은 [별도 기록](../reviews/document-editing-history-2026-11.md)에 보존한다.


## Empty structural elements (#574)

Core removes paragraph blank-line tails on Save
([#1107 contract](document-support-v1.md#paragraph-blank-line-tails-1107)).
For example, Shift+Enter at the end of a non-empty paragraph no longer blocks Save.
[Assistant sending uses only the active path](main-agent-v1.md#대화와-표시)
and excludes unsaved body content (#1106). Interior hard breaks remain content. Save retains
the live Editor state, selection and history; reopening shows the normalized file.

New and existing empty admonitions, quotes, list items and display equations are authored
structure and save by the same [Core rules](document-support-v1.md#empty-structural-elements-574).
Space-only input in an admonition, quote or list item also saves: Core normalizes it to
empty content (#624), including whitespace inside formatting-only marks and break-only content.
Links retain their URL/title even with a whitespace-only label; formatting that cannot
round-trip is refused with guidance while the original file remains unchanged.
Save acknowledges the current Editor state without replacing it; reopening shows the
empty structure and its guidance. Meaningful inline nodes and content with visible text
keep the existing save rules. Editor does not implement a separate whitespace predicate.
Empty equations retain their official numbers. Apply may clear an equation; Cancel/Escape
restores its applied value (including empty) and never deletes the block. New equations still
auto-open their form. Changed property drafts remain excluded from Save until Apply.

Empty elements show localized guidance: “Enter callout text”, “Enter a quote”,
“Enter a list item” and “Enter an equation”. Text surfaces use view-only decorations/NodeView
attributes and CSS generated text; the atomic equation uses a noneditable NodeView surface.
These prompts use the Figure empty-state subtle text and small sans-serif type tokens,
never enter Core content/clipboard serialization, and disappear as content is entered.
Language switching refreshes guidance without changing document state or history.

## Code highlighting

Highlighting is display-only and keeps the existing lowlight common language set. Its grammars load when a code block first exists, without changing document, selection or history. Empty/unregistered languages or a grammar load failure keep literal editable code and its language; language edits still use the existing Core code operation and canonical fence. The deferred chunk reduces the initial entry, not total deployment size.

Changing the code language or body preserves any [fence info after the language](document-support-v1.md#code-fence-info-2071). When that info is present, the language menu disables Plain text because the saved fence needs a language.

Triple-clicking the code body's `<pre>` padding or blank line area selects only the code
textblock, matching engine-handled text clicks (#724). The same editable-wrapper boundary
as Figure/Table captions otherwise allowed native selection into the next paragraph.
The shared mousedown handler prevents that default selection; subsequent typing/deletion
preserves neighboring blocks. Code-language controls and normal code drag selection
retain their existing behavior. `caption-selection` covers this shared failure path.

The code-language control is a single 28px compact outlined dropdown button (#645),
showing the current literal language or localized Plain text for an empty fence.
This supersedes #499/#527's direct-input decision. The shared DropdownMenu owns Tab/Enter/Space
entry, arrow navigation, typeahead while open, Enter selection, Escape dismissal and focus return.
Radio items expose the current choice through a check mark and `aria-checked`.
Read-only documents disable the trigger.

Plain text (empty language) is first, followed by the original 16 choices and the remaining
lowlight common grammar names. The static metadata lives only in `code-language-options.ts`,
without importing the deferred grammar module. `plaintext` is represented by Plain text;
`html`/`xml` and `bash`/`shell` remain distinct literal fence choices. No aliases are normalized.
An unlisted value from a file or CLI (including `js`, `mermaid`, `toml` or literal `plaintext`)
is shown unchanged in the trigger and as a checked menu item. Opening/dismissing the menu
or choosing the current item changes no document data. Only selecting another value edits it.

Language changes and Undo/Redo use the existing Core operation and editor history.
Core and CLI continue to accept arbitrary language names. This Editor-only selection interaction
adds no Core semantics, storage format or CLI command. The removed text field has no local
composition state; code-body composition remains ProseMirror-owned.

## Continuous editing

ProseMirror owns selection, replacement, clipboard slices and history among the existing supported blocks. Core still owns all
persistent changes and canonical semantic validation.

### Select all within an editing surface (#723)

Every textblock (paragraph, heading, list-item paragraph, code block, paragraph
inside a quote/admonition, table cell, table/Figure/Mermaid caption and explicitly
edited endnote body) uses the same Ctrl+A (Cmd+A on macOS) policy (#751).
The first press selects only that block's inline content, including formatting,
inline atoms and supported line breaks. Displayed numbers, properties and other
blocks stay outside it. An empty block retains its caret on the first press.
A consecutive second press, with no intervening editor transaction, selects the
whole document with AllSelection. Any intervening transaction resets this state.
An already complete nonempty block selection (in either direction) expands
immediately, even when made independently; empty blocks require two presses.

NodeSelection (including a Figure/table), cross-block selections and read-only
endnotes retain the engine's whole-document selection on the first press.
Ctrl+A does not enter endnote editing or change its input protection. During
composition inside an editable textblock the shortcut is consumed without
changing its content or composing selection. Mouse drag and Shift+click
multi-block selection remain engine-owned and unchanged.

`EXPAND_SELECT_ALL_TO_DOCUMENT` in `document-interaction.ts` is the single product
policy switch, currently true, with no settings UI. When false, repeated presses
and already complete ranges stay inside the current textblock; node, cross-block
and read-only-endnote selections are retained instead of expanding. This switch
controls this Editor shortcut, not pointer selection or Core/CLI semantics.

Replacement and Backspace use the engine's normal text transactions and history;
one Undo restores the rich content. This is Editor-only selection behavior and
adds no Core operation or CLI surface. The existing `continuous-editing` browser
regression covers selection, replacement, Backspace, empty surfaces, Undo and
Chromium composition across these textblocks, including Mermaid caption input/model
checks restored with [#750](https://github.com/litzio/litzio/issues/750).
The separate caption regression also verifies composition cancellation and real-file
Save → Reload; see [Figure authoring](figure-authoring-v1.md).
Native Windows IME and native macOS
keyboard behavior remain manual verification boundaries.

### Shared history and editing boundaries

With focus on a nonediting surface in the active document window (paper margin,
gray background, sidebar, tab chrome or nonmodal notification controls), Undo/Redo also dispatches to that active
Visual editor's existing keymap (#772). It uses the same focus return and engine
selection restoration as command-center Undo/Redo, including input-rule precedence.
Native input/textarea/contenteditable history remains local. Open dialogs, command
center and Settings, Source/comparison/read-only tabs, busy sessions and IME composition
exclude this shell dispatch. Other tabs/windows are untouched. Keyboard dispatch does
not apply or discard unrelated property drafts; the existing draft lifecycle still
governs changes to their own target. This is Editor interaction, with no Core/CLI change.

While a modal is open (#831), native Undo/Redo may edit only inputs within that
modal's portal subtree. Chromium shares native input history across the document;
the shared Dialog cancels `beforeinput` history actions targeting outside that
boundary before they edit or transfer focus. Native input Undo/Redo inside the
modal remains available, including after its own history is exhausted. Descendant
menus remain inside the boundary; a nested modal enforces its own narrower boundary.
This includes Settings, confirmations, command center and file dialogs. Base UI
continues to own focus trapping, accessibility hiding and dismissal. Nonmodal
notifications retain the shell history behavior above.

Undo uses Ctrl+Z; Redo uses Ctrl+Y or Ctrl+Shift+Z on Windows (Cmd+Z and
Cmd+Shift+Z on macOS). In the editor, a Hangul IME's opaque Ctrl+Y/Z keydown
(`Process`/`Unidentified`, keyCode 229/0) uses physical `KeyY`/`KeyZ` only as
a fallback into the same engine keymap, retaining one-step history and Markdown
input-rule Undo. Real composition, Alt/AltGr and Shift combinations are excluded;
visible characters keep their layout's normal bindings. These keyboard interactions
add no Core operation or CLI command (#468).

Whole-document selection followed by Backspace/Delete starts a separate ProseMirror history
event, even immediately after a property Apply or insertion. One Undo restores the exact
pre-delete document, including Figure image path, alt text, caption, labels and references;
it does not also undo the preceding Apply. Asset files are retained through deletion/Undo.
This is an Editor keyboard/history boundary using the engine's deletion and `closeHistory`,
not a new semantic operation, so no Core or CLI command is added (#427).

The structure guard uses one path lookup for its fixed opening snapshot; document-local
groups preserve first appearance and split-part order. Every document-changing transaction
still receives full representability validation. Validation normalization and the appended
transaction's actual locator normalization remain separate, including fresh locator allocation;
no transaction result cache or incremental semantic engine is used. Save independently validates
the submitted document before collecting Core edits. This changes lookup cost, not admission,
deletion declarations, history, or canonical write rules. Measurement scope and limits are in
the [guard performance record](../reviews/editor-guard-performance-2026-10-23.md).

Unchanged block-handle rows retain their rendered controls, while geometry, visibility, menu state, move restrictions
and language changes still update them. Geometry reads are retained; equal measured geometry
reuses the previous state. Source-path identity also invalidates that state,
and draft changes invalidate the hint callback, preserving move permissions after reorder or
same-sized content changes. Equation/Figure/Table display numbers share the Core-computed result
only for the identical immutable engine document, as endnote/citation numbering already does.
A changed document recomputes numbering; source semantics and canonical output are unchanged.

- Enter splits prose and headings, exits a heading at its end, and creates space
  beside an atomic block. Enter at the start of a non-empty heading opens an empty
  paragraph above it and keeps the caret at the heading start. Enter on a selected Figure/Table/Equation opens properties,
  as described below. Backspace/Delete use engine joins and selections. A
  heading joined with prose that has line breaks becomes a paragraph to retain them
  (headings hold marks and inline atoms but no line breaks, #58).
  Admonitions, Figures and table cells are isolating: they never silently become prose.
  At the start/end of a non-empty top-level paragraph or heading, Backspace/Delete
  first node-selects an adjacent selectable atom (for example an Equation or divider),
  without changing content or adding a history event. The existing node selection
  styling makes this step visible; pressing Backspace or Delete again deletes it
  through the normal engine path, including the existing reference-deletion handling.
  Prose joins, empty-paragraph removal, list lifting, isolating boundaries and a
  Backspace at the first block keep their existing behavior. Selection uses the
  engine's `selectNodeBackward`/`selectNodeForward` before its join commands; no Core
  operation or CLI command is added for this keyboard interaction.
- Backspace at the start of a top-level paragraph directly after a bullet or numbered
  list joins it into the visually last item (the deepest last item when the last item
  has a nested list): an empty paragraph is removed and the caret moves to the end of
  that item's text; a written paragraph's text is appended there, with the caret at the
  join point. One engine replacement removes only the boundary between the two text
  blocks, so marks and inline atoms (math, endnote references, citations, cross-references)
  move unchanged. No new item is created, and the join is its own Undo step, separate from
  typing just before or just after it. Save writes it through the existing list content and
  block deletion edits.
  Backspace inside a list keeps the engine's list lifting: an empty item or an item start
  lifts it one level.
- Backspace/Delete first read the native caret when a caret key (Home, End, arrows) has
  moved it but its `selectionchange` is still queued, so the key acts on the moved caret.
  Otherwise no keymap would match the stale engine selection, the browser would merge the
  blocks itself, and the engine would re-read them without their inline atoms. Only an
  engine text selection and a native selection inside this editor's text blocks are read.
- With a caret in an editable top-level heading, Tab changes H1 to H2 (one level
  deeper), and Shift+Tab changes H2 to H1 (one level higher). Each change is one
  Undo step and keeps content and caret. Tab at H6 and Shift+Tab at H1 keep the
  heading and focus unchanged. A text selection still uses Tab to reach its
  formatting toolbar; table, list and code Tab behavior is unchanged.
- Tab/Shift+Tab move between table cells. Tab in the last cell of an editable
  table adds a row below it and moves the caret to the new row's first cell,
  through the same command, session locators and Core Save operation as Add row
  below. The row addition is one Undo step. Shift+Tab in the first cell enters
  preceding prose (creating a paragraph at a document edge). Read-only tables
  retain the existing navigation without adding a row; Tab does not act during
  IME composition. Enter leaves a table, a Figure caption or a simple admonition.
- The document end stays reachable. Control+End (Command+End or Command+ArrowDown
  on macOS) uses the same destination as the click below the document: the end of
  a final paragraph, or a new empty paragraph after any other final block.
  Shift-modified document-end shortcuts retain the engine/browser's selection behavior.
  ArrowDown on a node-selected final block or the gap cursor after it (including
  after an Equation Apply) moves to a paragraph below, using the same destination.
  ArrowDown on the last line of a final table
  row, list, quote, admonition or caption moves to a paragraph after it. A click in
  the empty area below the document puts the caret at the end of a final
  paragraph. After any other final block, both create an empty paragraph there.
- Figure, Table, block Equation and inline math distinguish selection from property editing (#557).
  A single click selects the object without opening a form. Double-click or Enter on an
  engine node selection opens the object's content action: the source form for block Equation
  and Mermaid, properties for image Figure, Table and inline math. Block objects also show the
  [object tool row](ui-patterns-v1.md#p03-편집-진입). The Table's
  metadata number area is its object selection/double-click surface. Figure (including
  Mermaid), Table and block Equation label chips open the existing metadata popover and
  focus Label on click or keyboard Enter/Space (#847); block selection itself still opens
  no form. Cells and both Figure/Table
  captions retain normal text/caret/word selection. Figure image, empty-content and error
  surfaces and block/inline formula previews use the same entry path.
- Endnote definitions use the same explicit selection, Enter and double-click entry pattern for
  in-place editing. Their read-only state and the ownership of their formatting and insertion
  tools are specified in [Endnotes](footnotes-v1.md#editor).
- Opening properties changes neither document nor history; re-entry preserves the current
  draft and error. A newly inserted empty Equation still opens automatically. Block Equation
  edits in its document position: a full-column, auto-growing code-style LaTeX field, draft
  preview with computed number, label and actions. Inline math uses a wider BlockProperties
  popover with a wrapping multiline field; pasted line breaks become spaces and plain Enter
  submits as before. Below the field, a non-empty draft renders as inline math in text
  does, scrolling within the popover; an unrenderable draft shows Equation's preview error
  and can still be applied (#1998;
  [example](../reviews/assets/1998-inline-math-preview/inline-preview-light-1440.webp)). Both forms use explicit Apply, Cancel and Escape. Outside
  click, blur and selection movement neither apply nor discard drafts. Save/Source and tab
  switching retain them under the [editing-session contract](editing-session-save-v1.md#applied-content-and-drafts).
  Type `$source$`, choose **Inline math** from the slash menu, or press Ctrl/Cmd+Shift+6
  to start inline math (#1942). At a caret, the menu and shortcut open the same LaTeX
  form. The slash command consumes its trigger and search text. Apply inserts the
  formula in one Undo step. Cancel or Escape returns the caret without inserting an
  empty formula. With selected text, the shortcut converts it to LaTeX just like
  the selection toolbar's **Inline math** button.
  [Table cell example](../reviews/assets/1942-inline-math/table-math-light-1440.webp).
  Block Equation's Properties opens a separate label/number metadata popover (#788).
  Its Edit source, formula double-click and node-selected Enter enter the source form directly (#637).
  Only one of these forms can be open: keyboard re-entry while metadata is open retains its
  draft/error; source editing hides the tool row. Edit source pressed while metadata is open first applies
  valid label/number values, then opens source with those applied values and the current LaTeX.
  Invalid values keep metadata open. A pointer on the formula completes valid metadata like
  any outside click; once it is closed, double-click enters source. Cancelling source discards only that source
  form's changes, preserving metadata already applied before entering it. Entering source with
  unchanged metadata adds no document change or Undo step.
  Native text drag/drop and paste within a block Equation source or label field change only
  that draft; they do not create document content or history and Cancel leaves Save unchanged.
  Deferred opening focus for Equation, Mermaid and image Figure properties is cancelled by
  any trusted pointerdown or keydown after scheduling, including input inside the form,
  Tab/Shift+Tab out of the form, caret movement within the same editor and a trip back
  to the original focus owner. Once the user interacts, opening focus has no work left. The opening
  pointerdown/Enter precedes the capture listeners; keyup is not a cancellation signal.
  Programmatic focus is not user input, so the insertion command's editor focus return does not
  cancel the pending source focus. Listeners are removed on execution, cancellation and unmount.
  New Equation and Diagram insertion still hands focus to their source field on the next frame.
  Escape in a focused block menu closes that menu and preserves the property draft (#664).
- Figure, Table, block Equation and section-label metadata share the target-wide metadata popover (#791, #788;
  [Figure placement/completion](figure-authoring-v1.md#anchored-figure-properties-757)).
  Done/outside pointer completion applies and Escape cancels. Invalid input retains the
  form and values. Keyboard focus movement alone does not apply; keyboard Save includes
  only applied content. Outside pointer completion preserves the clicked focus/caret. Before applying, the
  shared metadata form reads a focused document text selection through the engine's
  public DOM-position and selection APIs, even if native selectionchange is still queued.
  It does not focus the document when the pointer moved to another surface.
  Clicks inside a separate dialog (confirmation Cancel/Keep editing or Settings)
  retain the metadata form and draft; they do not complete the edit.
  Existing preview typing guards and source/inline Apply/Cancel behavior remain.
  #1626 places the common action row nearest the target: first below it, last above it.
  The row holds only Done. DOM/Tab order matches the visual order;
  side changes retain draft controls and native input focus/selection. Direction selection uses
  maximum media size, without a fixed preview box. [Shared action layout](figure-authoring-v1.md#stable-metadata-actions-1626).
- Mermaid Figures reuse the block Equation's in-document source editing surface and shared
  PropertyForm, with draft preview, label and explicit Apply/Cancel. Caption editing stays in
  the document. The [Figure contract](figure-authoring-v1.md#mermaid-editor) defines rendering,
  source normalization and error handling; the same draft, focus and native input drag rules apply.
- In any shared properties form (Equation, inline math, Figure, Table or section label),
  Ctrl+Enter on Windows/Linux or Cmd+Enter on macOS submits the same Apply path, including
  validation and errors. Busy forms ignore Apply. Composition and Shift/Alt-modified keys
  do not Apply; plain Enter inserts a newline in block Equation/Mermaid source and Escape cancels.
  The binding is local to the form; prose Mod-Enter keeps its existing hard break behavior.
- Applying, cancelling or escaping an inline math form immediately restores the editor caret
  just after the formula, preserving its marks and subsequent typing. Remove keeps the existing
  explicit conversion to applied source text. Each inline form registers its own draft even
  when several belong to one paragraph; cancelling one never clears another.
  This is Editor interaction only and adds no Core operation or CLI command.
- Closing block properties with Apply, Cancel or Escape retains a text selection
  already inside the edited block (a Figure caption or Table cell). Otherwise,
  focus returns to a collapsed caret just after the block: the start of following
  text, or the engine's gap cursor at a closed block boundary/document end. This
  focus move adds no document content or history event. Subsequent typing edits
  that text or creates prose at the gap; it does not replace the applied block or
  lose its reference target. Section-label properties return to the following
  heading, keeping the label directly before it. Ordinary character input and IME
  composition on a node-selected Equation, image/Mermaid Figure or read-only endnote
  are ignored (#714 owner decision). They do not replace the block or caption,
  create a paragraph or add a history step, with or without an initial `Process`/229
  keydown. The shared selected-preview input boundary keeps the native typing surface
  read-only throughout the block selection, without blur or deferred focus restoration;
  clicking another text surface permits normal
  input again. This policy changes no Enter, arrow, Delete/Backspace or clipboard
  commands. Accepted clipboard slices still
  go below a node-selected Equation, in one undoable transaction, retaining the
  existing unsupported-content and duplicate-label checks. An accepted empty slice
  is consumed without changing the Equation, label, selection or history, and
  without creating a paragraph. Backspace/Delete on a node-selected Equation still use
  the engine's normal deletion. Other node kinds retain normal engine replacement
  behavior.
- The adapter repairs session locators after engine edits. New blocks and
  heading/paragraph conversions use existing Core insert/remove operations;
  missing source blocks become explicit deletions. Unsupported blocks reject
  native admission under [Native document support](document-support-v1.md).
  No raw Markdown or editor JSON is passed to Core.
- Clipboard DOM uses ProseMirror serialization/parsing, including typed semantic
  attributes for atoms and table alignment. Supported slices receive fresh
  session locators. Unsupported rich content is rejected before replacement or
  cut, retaining the source selection and clipboard with a visible reason.
  Labels are preserved. A paste whose Figure, Table or Equation label repeats another
  explicit label is rejected until the user chooses a distinct label or cuts the
  original target to move it (#1847). Core `assertPastedLabelsAvailable` compares MyST
  identifiers of the labels the paste adds with the document's other Figure/Table/Equation
  and section labels, and with each other: such a pair fails Save in any order. Duplicates
  already in the document do not block other pastes. A copy drop (Ctrl-drag, or Litzio's
  clipboard dropped from elsewhere) adds labels and is checked the same way with the same
  notice; a block move drop keeps its labels and is not checked (#1851). Implicit heading IDs are not
  checked on paste and are left to Save, as before: a label equal to an unlabeled
  heading's automatic ID pastes, and Save refuses it with the duplicate-label error only
  when the heading is already there when Save applies the label.
  Fixed Figure/Table/Equation enumerators travel with the typed attributes and the
  new-locator insertion payload; Host replay uses Core `updateEnumerator` so Cut/Paste,
  drop/copy and duplicate normalization preserve them through Save/Reload (#720).
- New empty prose and empty remnants of cross-block replacement are session space
  and are omitted from canonical storage. Clearing an existing block in place and
  incomplete semantic fields retain existing Save validation and draft recovery.
- Ordinary typing and composition use the engine's DOM input handling. No custom
  IME, cursor, selection, history or clipboard engine is introduced.
- A caret key pressed right after the editor regains focus moves the caret as at any
  other time; Control+End reaches the document end and Control+Home its start. The engine
  still restores its own caret when focus arrives without a key (Tab, or a DOM `focus()`
  after which the browser resets the caret), also when only a modifier is pressed. Since
  `prosemirror-view` 1.42.9 the engine's delayed post-focus check keeps a DOM caret that moved
  after focus. Its start-of-document heuristic still takes a key's caret for a browser reset;
  a pinned patch skips it after a key ([cause](../reviews/prosemirror-focus-caret-2026-10-09.md),
  [current patch and removal condition](../contributing/dependency-patches.md)).
- Native DOM focus (including Tab and shell dialog/menu focus return) synchronizes the
  retained engine selection before the DOM observer can read Chromium's document-start caret
  (#542). A recent click before opening a dialog must not disable this restoration. It adds
  no content/history event and applies only at focus, without blocking later native caret
  movement. The pinned `prosemirror-view` patch owns this ordering; remove this addition when
  upstream passes both real-click and held-check `citation-authoring` cases without it.
- A post-focus selection check must also preserve a later pointer or touch destination (#489).
  A body click made from another field (such as the metadata title) must keep its caret and
  typing even when the check runs before the native `selectionchange` is read.
  `prosemirror-view` 1.42.9 provides this without the patch: its delayed check restores the old
  caret only while the DOM caret is still where focus left it. `document-title` forces that
  order for a pointer click (unpatched 1.42.4 fails it; 1.42.9 passes with and without the
  patch). Touch is not exercised separately.

Core `insertParagraph` accepts InlineContent directly (CLI `insert-block --content`)
so rich content is never staged as flattened text. Core `insertTable` accepts optional
column alignment, also exposed by CLI `insert-table --align`. Text-block conversions
and selection replacement compose existing Core operations, already available
headlessly. Block-menu Paragraph/Heading conversion saves like
other engine conversions, and Core `convertBlock` (CLI `convert-block`) is the same
conversion for headless callers. Headings hold inline content without line breaks
(#58), so a paragraph with line breaks is refused with a visible reason instead of
losing them. Heading edits save through Core `updateHeadingInlineContent` (CLI
`update-heading`). Heading level changes from the menu or Tab/Shift+Tab save
through Core `updateHeadingLevel`, already exposed by CLI `update-heading-level`;
the keyboard shortcut adds no semantic operation or CLI command. Cursor navigation,
including reaching the document end, and session identity repair require no CLI command.

Subscript and superscript are InlineContent marks (`subscript`, `superscript`) written as
the MyST `{sub}` and `{sup}` roles, for text notation such as H{sub}`2`O or m{sup}`2`;
mathematical meaning belongs in inline math. They never nest in each other and hold no
references, footnotes or citations. Source that does, or a role with `class`/`label` options, is rejected at native admission. Headless callers use the existing `--content` JSON, so no CLI command is added.

[Citation atoms](citations-v1.md) hold the explicit role and exact key group, with optional bold,
italic or deletion marks. Core supplies their number policy and text. Supported clipboard slices,
normal editing and Save preserve those attributes and the bibliography declaration. Citation
authoring UI and bibliography resource reads follow the [Citations contract](citations-v1.md#editor).

## Lists and checklists

A checklist is Tiptap's own task list and task item (`@tiptap/extension-list`), saved
through the [Core checklist contract](document-support-v1.md#checklists-1893); Litzio does
not implement a checkbox editor. Its items edit like other list items.

- Insert: “Checklist” / “체크리스트” in the Lists group of the `+`, slash and block insert
  menus (key chip `[ ]`), or `[ ] ` / `[x] ` typed at the start of a top-level paragraph,
  which follows the other Markdown block shortcuts (Undo right after restores the text).
- Check: click the checkbox, or press Ctrl+Enter (Cmd+Enter on macOS) in the item's own text;
  in a nested non-checklist item it stays a line break. Each check, by click or key, is its
  own Undo step, separate from the edits just before and after it. Read-only views (Read, plugin `ui.DocumentView`, comparison, template
  preview) show the state and do not change it.
- Enter adds an unchecked item, Enter on an empty item lifts it and then leaves the list,
  Tab/Shift+Tab nest and lift, and Backspace behaves as in other lists. Ctrl/Cmd+Shift+9
  makes a list a checklist and Ctrl/Cmd+Shift+8 / 7 make it bullets or numbers, nested
  lists included, like the existing list shortcuts; Save writes the result as one list.
- Copy, cut and paste inside Litzio carry checklist items with their check states, whole or
  partial, nested or mixed with other blocks. The copied HTML keeps each item's checkbox with
  its state, so other HTML editors and mail show the checks; pasted back into Litzio, that one
  checkbox at the start of a typed checklist item is read as its check state, not content.
  Copied plain text has no check marks.
- The 16px native checkbox stands in the bullet column on the item's first line and uses
  the accent token. Checked item text keeps its normal style. Captures at 1440px:
  [light](assets/checklist-1893/after-1440-light-ko.png),
  [dark](assets/checklist-1893/after-1440-dark-ko.png),
  [slash menu](assets/checklist-1893/slash-menu-1440-ko.png).

## Reference display settings

In-text Figure/Table/Equation references use Core's per-document [reference templates](heading-numbering-v1.md#reference-templates-445).
Without settings they read `Figure 1`, `Table 1`, `(1)` (MyST U+00A0 no-break spaces for Figure/Table). The Document settings dialog's Reference style choice changes
one document attribute through the existing Undo/Redo history; Save applies Core
`updateReferenceTemplates` alongside heading settings. Target identities, reference roles,
caption text and the equation's own right-hand `(N)` number stay unchanged. Chips in table
captions, target choices, accessible names and menu search follow the same template values.

## Table cells and captions

Table cells and Figure/Table captions use the supported InlineContent contract. Core updateTableCell/insertTable accept text or inline content (CLI
update-table-cell --content and insert-table --cells). A cell can hold an inline hard break.
A [complex table](table-caption-v1.md#complex-tables-2015) takes the same grid as `inspect --format json` gives it:
Core insertTable/updateTableCellBlocks (CLI insert-table --grid and update-table-cell --blocks) and shared authoring.
Core updateFigure/insertFigure accept text or inline captions (CLI --caption-content).
Figure content, caption and label may all be absent (a pending Figure). Pending/image
transitions preserve the container, label and caption; pending Figures participate in the
same editing state and history. See [Figure authoring](figure-authoring-v1.md) for
the persistence boundary and insertion behavior.
A Table caption is a required child immediately after the rows. Its authored content may be
empty (Save omits an empty caption). It is edited directly below
the grid with the shared rich-inline controls. Properties follow the [Table caption and label contract](table-caption-v1.md). The caption
input surface is always present without an Add caption step; clearing it removes saved
caption content.
Rows/cells keep their existing coordinates. ArrowDown from the final row enters the
caption, ArrowUp returns to the last cell, and Enter leaves the table. Shift+Enter
adds a hard break in a cell. Table-owned note paragraphs follow the caption. Whole-table
move, delete and history include both. See [Table caption and label](table-caption-v1.md).

Equation block metadata uses Core's document equation reference template (#676),
for example `식 (2)`. Without an authored template it combines the UI-language
Equation name with Core's default number text. Without a number it keeps only the
UI-language name. As for Figures, the properties form's accessible name uses the
same visible kind text, followed by the localized properties suffix. The number
beside the rendered formula remains `(2)`. This is display-only; Core semantics
and CLI operations are unchanged.

A Figure's caption is inline content in the single ProseMirror document, editable
in place with the existing formatting/clipboard controls. Property drafts and completion follow [Figure authoring](figure-authoring-v1.md#anchored-figure-properties-757);
there is no separate plain-caption field. Metadata completion keeps rich caption content. Legends and unsupported
inline elements reject the document at native admission.

## Table structure

For a simple table with a GFM pipe grid, Core
removes and moves body rows and columns and sets or clears column alignment (CLI
remove-table-row/-column, move-table-row/-column, update-table-alignment); the header
row stays first and a table keeps one column. The block menu applies them to the
caret's cell in one engine transaction each. Each opening-snapshot cell carries its
`row,column` as a session-only locator, like a block's `sourcePath` (ADR-0003), so Save
maps the edited grid to the snapshot. The Host then removes, moves, adds and aligns
through the same Core operations.

Native documents also admit [complex tables](table-caption-v1.md#complex-tables-2015)
with merged cells, multiple header rows, or paragraphs and lists in a cell.
The Editor preserves the grid and lets authors edit text in existing cell paragraphs
and list items. Row, column, and column alignment operations are unavailable for
these tables. The Editor does not merge or split cells, and paste rejects external
HTML tables with merged cells. See the complex table contract for the supported
grid, clipboard, and save behavior.

## Document title (#255)

Owner decision (2026-10-29, #722) replaces #255's leading-H1 title and #472's
H2-first authoring policy. The document title has one storage source: optional
frontmatter `title`. It is a single-line plain string, including an empty string.
Core operations, Native admission and final writes refuse line separators
(LF/CR, VT/FF, NEL, U+2028/U+2029), YAML literal/folded block scalars (`|`/`>`,
including chomping variants), inline formatting, math and nonstring values with
`native-metadata` and single-line corrective guidance; none are flattened.
An absent title or an empty document is valid. No body heading is inferred, duplicated or synchronized as
the title. The title has no label or reference target.

Core `EditableDocument.title` exposes the optional string.
`updateDocumentTitle(document, string | null)` sets it or removes the field with
`null`, using the shared YAML library and preserving other metadata/comments.
CLI `update-title <file> (--text <text> | --remove)` calls that operation; an
empty `--text` stores an empty title. It supports the existing revision guard,
dry-run and `apply-batch` (`text` or `remove: true`). `inspect` displays the title
separately from body nodes (JSON `title: null` means absent).

Editor keeps the title input above the body, preserving its one-line title slot height
when empty (#786). The empty placeholder is vertically centered small UI text: `Add a title (optional)` /
`제목 추가(선택)`. Input uses the document font/H1 size immediately; clearing it restores
the small hint. The focus outline sits outside the slot with the existing spacing token,
leaving visible room around both hint and title without moving the input or body. Both are
plain text only. Its value is a
ProseMirror document attribute in the same state/history as body edits. It does
not create an editor body block or snapshot path, and does not appear in
Outline. Ctrl+Z/Ctrl+Y/Ctrl+Shift+Z use engine history while the input is focused.
Tab reaches the title after document settings, then enters the body editor.
Enter, including Shift+Enter, enters the existing body without inserting a line
break. Input/paste replaces runs of line separators with one space, following
the existing inline-math input convention; other characters and surrounding
spaces are retained. Visual wrapping does not add stored line breaks. Save and
Source replay the Core title operation. Recovery snapshots and their plaintext
salvage copy retain the title. Clearing the input stores an empty string.

Every H1–H6, including a leading H1, is a body section. Body insert/slash and
Paragraph/Heading conversion menus offer H1–H6 (current level excluded in the
block menu). Heading marks and references retain their existing rules. The
leading H1 and its label can move, accept preceding blocks, change level, or be
removed like other sections. There is no fixed-title guard, label exception or
Save replay bypass. Adding, changing or removing metadata title never changes
body heading levels, labels or content. Unrelated frontmatter stays as written. Existing
leading-H1 input opens as a body section without migration.

Stored logical levels are independent of output heading placement. The installed
MyST compatibility observations and numbering boundary are recorded in
[Heading numbering](heading-numbering-v1.md#myst-title-and-output-boundary-722).

## Sections

Block-menu Move up/down (#516) reuse the drag reorder transaction and Core
`moveBlock` semantics in Save replay (`reorderBlocks`; CLI `move-block`). Each moves past one visible
body block in one Undo step. A drag that keeps the visible order creates no document change.
A heading moves alone, independently of the section commands below. Endnote, boundary and
active-draft restrictions match drag.
See [unified menu behavior](editor-ux-shell-v1.md#unified-action-menus-516).

A section can be moved or deleted. It is computed from the current
top-level blocks: a heading, the label targets directly before it, and the blocks up to
the next heading of the same or a higher level. It has no identity or Markdown syntax
of its own (ADR-0003). One Core rule (`@litzio/core/section`) serves Core `moveSection`/
`removeSection` (CLI move-section/remove-section; `inspect` shows each heading's range)
and the Editor. A heading's block menu moves its section past the previous or next
sibling section, or deletes it, in one engine transaction. Save reuses the existing
block order and deletion path, and the result matches the Core operation. Heading
levels never change. Supported label targets move or are removed with their section.
[Endnote](footnotes-v1.md#core) definitions belong to no section: a section ends at the
end of the body, moving or deleting it leaves them, and deleting a section that holds the
last reference to one is refused before anything changes.

## External clipboard

External clipboard HTML (web pages, Notion, Word) is normalized before the
engine parses it (`transformPastedHTML`, `apps/editor/src/external-html.ts`). It
rewrites semantic HTML into the editor's own block markup, so ProseMirror still
parses, fits and replaces the selection in one transaction (one Undo), and Save
still goes through Core validation. Litzio's typed clipboard is not normalized, and
a clipboard image file (PNG, JPEG, GIF or WebP) still takes the #59 asset path first.

- Kept: paragraphs, H1–H6, bullet/numbered lists within List v1, checklists (a bullet
  list whose every item starts with a checkbox, as rendered GFM writes them; an item with
  no text, and a wrapper holding only such items, are kept), single-paragraph
  quotes, `<pre>` code (whitespace kept, a `language-*` class as the language, one
  trailing newline dropped), dividers, rectangular tables with inline cells and `<br>` breaks, and
  bold/italic/strikethrough, subscript/superscript (`sub`/`sup` tags and
  `vertical-align` styles), inline code and links as the engine's mark rules read
  them. Only http(s), mailto, tel, ftp, relative and `#` targets stay links; a `#`
  target is an ordinary link, never a cross-reference. Column alignment comes only
  from a uniform HTML `align` attribute, never from CSS.
- Dropped silently: wrappers, classes, ids, data and vendor attributes, layout
  styles and blank paragraphs. Dropped with a notice: visual styles (font, size,
  color, underline, alignment), other link targets, images and
  drawings (no download), table captions (kept as a paragraph before the table) and
  header cells outside the first row (the first row becomes the header row).
  Unsupported inline semantics are never dropped silently: `kbd`, `samp`, `var`,
  `cite`, `abbr`/`acronym`, `dfn`, `q`, `time` and `data` keep their text with a
  notice, which also covers lost metadata such as an `abbr` title or a `datetime`.
- Refused, keeping document, selection and clipboard: merged or nested table cells,
  ragged rows, cells, list items or quotes with several paragraphs or other blocks,
  headings with line breaks, links around blocks, embeds and media, other form controls,
  checkboxes on numbered items or on only some items of a list, MathML, definition lists
  and collapsible sections, and `ruby`,
  whose annotations would run into the base text if flattened.
- Word writes list items as `mso-list` paragraphs rather than HTML lists; this one
  vendor rule turns them into lists so they do not become "·"-prefixed paragraphs.
  A skipped level, or a level above the list's first item, is refused rather than
  lowered or filled with invented items.
- At the paste edges only a paragraph joins the text around the selection; edge
  headings, lists, code blocks and tables stay whole.
- Limits: checklists drawn without form controls and code copied without `<pre>`
  (styled `<div>` lines) arrive as ordinary lists and paragraphs.

The result uses existing blocks and InlineContent only, so no Core operation or CLI
command is added; pasting is an editor input interaction.

### Plain-text Markdown paste (#1843)

Clipboard text without `text/html` (Notepad, `.md` files, AI chat source) is pasted as Litzio
formatting only when Core reads all of it as a document. Core `readMarkdownFragment` reads the
text as the whole body of a native document by prepending an empty YAML mapping. It uses the
same admission and canonical round-trip as opening a document; the Editor projects the blocks
with the Core → editor projection that opening uses. No Markdown is read in the Editor.
`text/html`, Litzio's typed clipboard and image files keep their existing precedence.

Standalone HTML comment blocks (#2078) have no Visual content or block controls and appear in Source. Moving or deleting a neighboring block leaves an independent comment in the document. A selected range includes the comments it spans, including when it is deleted, cut or copied. Litzio's typed clipboard preserves their source on paste.

- All or nothing: if any part of the text is not native content (a checkbox on a numbered item,
  a list with checkboxes on only some items, a multi-paragraph
  list item or quote, unsupported HTML, an image, a directive with unsupported options such as a table's
  `:widths:`, bracket citation shorthand, an endnote definition nothing references), or the parse
  consumes source without leaving editable content (link reference definitions, used or not and
  at any depth; MyST comments, `%`; block breaks, `+++`), nothing is converted. The text takes
  the engine's plain-text paste, the same result as Ctrl+Shift+V (one paragraph per line), with
  no notice, as before. Consumed source is judged on the same source and parser options as the
  parse, so a leading `---` is read alike by both.
- Gate: when the converted content names a cross-reference target (a Figure, Table or Equation
  label or `:name:`, a section label `(label)=`), cannot be built, or holds a node the editor's
  paste does not carry, the conversion is given up at one point and the text takes the
  plain-text paste. A pasted label could collide with any target the document has (another
  label, a heading ID), so labels are never pasted as formatting; a paste never ends with
  nothing inserted. Headings without labels convert, as typed headings do.
- Formatting evidence: a converted text must hold a block other than a paragraph or inline
  content other than text and line breaks (bold, italic, inline code, links, math, references).
  Indented code and trailing-space line breaks do not count, because plain text indented by four
  spaces or with trailing spaces is not evidence that its author wrote Markdown. Text without
  that evidence also takes the plain-text paste. Arithmetic such as `2*3*4` is CommonMark
  emphasis and does count; Ctrl+Shift+V keeps it literal.
- Converted text is read exactly as Open reads it (a soft line break stays in its paragraph,
  `&amp;` is `&`). The slice takes the External clipboard path above: fresh session locators,
  the same edge rule (only a paragraph edge joins the surrounding text), the inline paste
  checks below, the structure guard, endnote label planning (endnote definitions referenced by
  the text are inserted as for Litzio's own clipboard), label duplicate refusal and Core
  validation on Save.
- Literal places: Ctrl+Shift+V uses the engine's plain-text paste. Code blocks and a caret
  inside inline code keep the characters, as before. Title, math, source and property fields
  are native text fields whose paste the engine does not handle. Dropped text stays plain text,
  also after a paste the engine skipped during composition: the paste state lives only for the
  paste event that set it.
- A table cell, table caption, table note, Figure caption or endnote definition accepts
  the inline content of one textblock. Pasting blocks leaves the document and selection unchanged.
  Headings and table captions refuse both hard and soft breaks. Table cells accept hard breaks,
  including external HTML `<br>`, and refuse literal soft newlines. Endnote definitions and
  table notes refuse pasted endnote references.
- History: every paste (Markdown, external HTML or plain text) closes the history group first,
  so one Undo removes the paste and keeps typing done just before it.
- URLs: the engine's paste rules are all off; they re-read document text after a paste, so they
  rewrote links that already had a target, linked text in inline code and pulled text after the
  caret into a link. They also turned `**x**` in pasted plain text into bold, even with
  Ctrl+Shift+V; text Core does not convert now stays as typed. The paste path links URLs
  explicitly instead, with one function for pasted and dropped text, Markdown and external HTML
  (`pasted-url.ts`). URLs are found as the Link extension finds them (linkify, its
  `shouldAutoLink`) and only with targets external HTML keeps:
  - only the pasted content's own text is read, so text around the paste (the `RIGHT` after a
    caret) never joins a link; with Ctrl+V and Ctrl+Shift+V, also over a selection (which it
    replaces, as before) and for dropped text, a URL alone or inside a sentence becomes a link;
  - adjacent text in one textblock is read together, so a URL that formatting splits
    (`<strong>https://</strong>example.com/path`, `https://example.com/*path*`) links whole to
    one target and keeps its formatting;
  - text that already has a link (an HTML `<a>`, a Markdown link, which keep their target and
    title) and text with a code mark or in a code block are not linked;
  - Litzio's own clipboard and block moves are pasted as they are.
- Limits: a leading YAML block in the pasted text is not frontmatter here and reads as a divider
  and text; Chromium's context-menu "Paste as plain text" cannot be told from Ctrl+V and is read
  as Markdown.

## Verification

Verification covers engine transactions, real clipboard and keyboard input,
composition events, Undo/Redo across Save, and canonical Save/Reload preservation.
Automated composition events exercise the browser input lifecycle, not an OS IME.

### Code-language selection verification (#645)

The existing `code-highlighting` scenario now verifies the selection-only control, all
common grammar names except the deliberately merged `plaintext` choice, retained html and
powershell, the checked unlisted `js` value, no document/history change on menu dismissal,
Base UI typeahead to rust, selection and Undo/Redo, empty language and python-repl selection,
code-body composition Undo/Redo and exact canonical disk Save/Reload. The language-input
composition/filtering tests were removed with that input. Deferred/failed grammar loading,
unknown-language fallback and theme contrast remain covered. The read-only transition test
exposed a stale NodeView editability snapshot; CodeBlockView now subscribes through the
existing useEditorState hook, disables menu choices and guards the existing update callback.
The popup explicitly uses its localized menu name instead of the trigger's current-value name.
Editor tests (317), workspace typecheck, production Editor build, `code-highlighting`,
`layout-rules`, `quiet-document`, docs and whitespace checks pass locally. The build retains
a separate deferred code-languages grammar chunk (139.88 kB). Master `15ef77e` (#640)
was integrated without conflicts; the same targeted checks pass on the combined tree.
Native Windows IME, Edge and
packaged Desktop were not tested locally; their existing CI/manual boundaries are unchanged.

Manual Before/After uses base `c71063faac8357880c079c03fa7577da1b0cb188`, the same scratch
`tmp/code-highlighting/code.md`, English, bundled Pretendard, persistent Windows Chrome,
1440×900 / 640×900, DPR/zoom 1, scroll top, language `js`, unchanged code body and pointer
at (0,0) for the closed control. Open-menu images follow a physical trigger click.
Only these representative PNGs are retained; generated traces/logs and the temporary
capture driver remain outside Git. These are manual visual evidence, not pixel gates.

| Width | Trigger Before / After | Menu Before / After |
| --- | --- | --- |
| 1440px | [Before](assets/code-language-645/before-1440-trigger.png) / [After](assets/code-language-645/after-1440-trigger.png) | [Before](assets/code-language-645/before-1440-menu.png) / [After](assets/code-language-645/after-1440-menu.png) |
| 640px | [Before](assets/code-language-645/before-640-trigger.png) / [After](assets/code-language-645/after-640-trigger.png) | [Before](assets/code-language-645/before-640-menu.png) / [After](assets/code-language-645/after-640-menu.png) |

`atom-boundaries` (#387) exercises real Backspace/Delete across six adjacent block
kinds and four caret block kinds. It checks the first key's selection/document,
visible Equation selection, second-key deletion in both directions, Undo/Redo,
real disk Save and Reload, first-block no-op and empty-paragraph removal. The baseline on `0475227` failed the first-key selection assertion: Equation and divider disappeared
from both heading and paragraph boundaries. The following matrix records that
baseline and the implemented behavior; each cell is Backspace / Delete. Lists use
the first/last item's boundary; quotes use their isolating text boundary.

| Adjacent block | Caret block | Before | After |
| --- | --- | --- | --- |
| Equation, divider | Heading, paragraph | Delete atom / Delete atom | Select atom / Select atom |
| Figure, table, admonition | Heading, paragraph | Select block / Select block | Unchanged |
| Code (textblock, not atom) | Heading, paragraph | Join / Join | Unchanged |
| Equation, divider, Figure, table, admonition | List | Lift item / Select block | Unchanged |
| Code | List | Lift item / Join | Unchanged |
| All six kinds | Quote | No change / No change | Unchanged |

The adapter only changes atom selection precedence for non-empty top-level prose;
it leaves the other keymaps in place. The baseline was gathered before the fix,
not inferred solely from dependency source. Tiptap 3.31.3's default Backspace chain
runs input-rule undo, first-empty-block conversion, `deleteSelection`, `joinBackward`,
then `selectNodeBackward`; Delete runs `deleteSelection`, `deleteCurrentNode`,
`joinForward`, then `selectNodeForward`. ProseMirror commands 1.7.2's join atom
fallback therefore deletes before the selection fallback. The higher-priority
Markdown input-rule undo and the existing list/empty-block commands remain intact.

`equation-node-selection-typing` covers actual preview selection and ignored ASCII
typing and CDP composition commit/cancel, with and without an initial IME keydown
and with repeated `Process` keys. The cancellation cases include Escape keydown followed
by a late empty composition ending after two animation frames. These inputs leave the full document, Equation/label,
rendered text and history unchanged, without adding a paragraph. A real body click
then permits ordinary composition and English input. Initial, post-composition and
control-focus-return `typing-again` cases check that native focus cannot redirect ignored
letters into the title. Shift+arrow/Home/End retain the existing native range extension,
and navigation followed by late cancellation preserves the document. The scenario also retains
single/multiline plain-text clipboard paste, duplicate-label paste refusal,
comment-only HTML paste as an empty-slice no-op with Undo/Redo preservation, real disk
Save/Reload and explicit Backspace/Delete. The Process-first path models the ordering in
[UI Events](https://www.w3.org/TR/uievents/#events-composition-key-events).
It does not verify a Windows Korean OS IME or candidate selection. Composition input,
with or without a preceding `Process`/229 keydown, is rejected on
selected Equation, image/Mermaid Figure and read-only endnote previews by the shared
`rejectPreviewComposition` handler at `compositionstart` and `compositionupdate`.
The native typing surface stays noneditable while that block is selected, so completion
or a late empty cancellation has no editable block range to replace. A focused read-only
root also retains the engine's block selection when Chromium proposes a default title
caret. The engine's logical editability remains enabled for existing keymaps and clipboard
commands; native range-extension navigation uses the engine/browser's existing selection
path. Explicit property-close commands enable native input before asking the engine
for their caret/gap cursor, even when the editor root already has focus.
A real text-surface click completes engine focus before enabling native input (#760), so
Tiptap's focus-only transaction cannot restore the preview's read-only root before that
click places its caret. This also covers entry from Figure/Equation properties and read-only
endnotes; table properties retain their existing explicit draft lifecycle. A real text-surface
click lets the browser place an editable caret, and explicit engine
navigation likewise restores normal native typing. No key-specific composition release,
blur or animation-frame focus restoration is used. Neither input path creates
an adjacent paragraph; `footnotes` and `mermaid-authoring` cover the same protection
and subsequent body input. Manual Windows Korean IME review remains: select the
Equation preview, type and commit `한글`, cancel another composition, and verify no
document change or new paragraph; then click prose and check normal single input,
Equation/label preservation, Undo/Redo and Save/Reload.

PR #314 review baseline (`3afb44f`): real clipboard paste of `Paste314` replaced
the selected `eq-power` Equation (`P = VI \\cos \\varphi`) with a paragraph and
removed its label. CDP composition (`ㅎ` through `한글`), both with and without an
initial 229 keydown, retained the Equation but appended `한글` to the preceding
`Before the equation.` paragraph. The strengthened adjacent-paragraph assertion
failed on that original implementation. During investigation, moving the caret
at `compositionstart` or routing through gapcursor's `beforeinput` produced
`ㅎ한글`: Chromium restarted its composing range after the first update. These
approaches were discarded. The #314 adapter prepared the caret at the initial
IME keydown, before that range existed; #714's input-ignore policy now supersedes
that placement. In pinned `prosemirror-view` 1.42.9, `input.ts` invokes custom DOM
handlers before its own keydown handler skips key code 229, while `domchange.ts`
can invoke `handleTextInput` during composition. Tiptap is pinned at 3.34.0.

Review follow-up baseline (`9198093`): after typing `QR`, selecting `eq-power`
and calling `view.pasteHTML('<!-- data-litzio-type="paragraph" -->')` removed
the Equation/label and changed NodeSelection at 29 to TextSelection at 30.
The HTML parser produced a non-null empty Slice; returning false delegated it
to `doPaste`'s default `replaceSelection`. The regression failed on that HEAD.
The handler now consumes this accepted empty slice without dispatching. The same
real paste pipeline is tested with existing undo and redo history, preserving
the full document, selection, focus and the existing paste Undo/Redo steps.


### Figure file name (#652)

Figure properties offer File name (stem only) in collapsed Advanced, with an explicit Rename
action (#757). Done/outside completion never performs this filesystem action; an unconfirmed
filename remains an unapplied draft across reopening, while Escape discards it. Advanced opens
when such a draft or error exists. The field is available for the already applied, loadable document-relative
image. External/absolute URLs, paths containing `..` or backslashes, missing images and a newly
chosen/unapplied Image path hide the field. Apply that image first to rename it. The Host checks
actual regular-image existence, real document-folder containment and #504 root/symlink policy;
a syntactically local hint never grants access. Extension is preserved and Korean stems work.
A collision, invalid name or Host refusal retains all input and shows the reason in the form.
Alt/Label validate before rename and apply only after success. Filename and its reference paths
are excluded from history; Alt/Label keep normal Undo/Redo. Other open forms follow a renamed
Image only if that Image input was unchanged, preserving Alt/Label and custom filename drafts.
A directly edited Image stays as entered and is validated by the existing Figure Apply path;
this preserves explicit user intent rather than silently selecting another file. See [session integration](editing-session-save-v1.md#figure-form-image-rename-652).

## History

The implemented slices were tracked in #41 (continuous editing), #54 (block conversion), #58 (rich headings/cells/captions), #75 (table structure), #76 (sections), and #60 (external clipboard). These issue references record provenance; the behavior above is the current contract.

### Code body copy (#991)

Edit and Read views offer a keyboard-accessible Copy code button beside the language
control. It copies only the current body text, excluding language, fences and captions,
and reports Copied or the existing clipboard failure message. It dispatches no document
operation and preserves selection, history and dirty state. Plain Markdown reading also
offers this action for fenced (including Mermaid) and indented code. Native Mermaid
Figures remain diagrams with their existing source form, rather than code-block controls.
This is an Editor clipboard interaction; Core operations and CLI parity are unnecessary.
The shared CopyButton first tries the Clipboard API, then a temporary textarea and
browser copy command if the API is absent or denied (#1049). The fallback restores
focus and selection. If both paths fail, the manual-copy guidance attaches to the copy button and is available as its accessible description.
`code-highlighting` covers real clipboard readback with the API absent and unchanged
engine selection/history.

Verification: Editor tests (409), workspace typecheck, Editor production build, docs and
whitespace checks; `code-highlighting` verifies real clipboard text, pointer/keyboard
copy and unchanged engine selection/Undo/Redo in editable and read-only states.
`text-mode` verifies fenced Mermaid and indented code clipboard bodies and unchanged input.
Manual visual evidence uses the same code fixture, Chrome persistent profile, 900px height:
[1440px English Light before](assets/code-copy-991/before-en-1440.png) /
[after](assets/code-copy-991/after-en-1440.png),
[640px Korean Dark before](assets/code-copy-991/before-ko-640.png) /
[after](assets/code-copy-991/after-ko-640.png).

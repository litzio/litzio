# Folder picker v1

- Status: Implemented
- Last verified: 2026-12-31. Browser check of typed image paths with two names differing only in case and of the fallback when the spelling differs. 2026-12-23. Favorites and recent folders in plugin file choice, the workflow output path and a detached window. 2026-12-22: Browser check of New folder in each folder picker, and of the save window for new document, Save as, plugin new file and the workflow output path, including a restricted Host.
- Scope: Host folder, Assistant attachment, plugin path, new document, Save as location, workflow output path and Figure image selection in the shared FolderDialog.
- Authority: [ADR-0009](../adr/0009-multiple-opened-folders.md), [Editor shell](editor-ux-shell-v1.md), [Host boundary](filesystem-host-boundary-v1.md).

<a id="folder-presentation-522"></a>
<a id="option-a-verification-522"></a>

## Behavior

Browser and Desktop use the same Dialog, Button and Input components, Lucide icons and product tokens. There is no OS picker. The dialog has a title, navigation bar, a left column of favorites, starting places and recent folders, a central scrollable list, and a selected-name/action footer. The list takes the available height. Width and height are bounded by the viewport, including the minimum supported 640px width. Dates and times follow the existing conversation-list locale format; the column is hidden at narrow widths. There is no resize handle.

- Click selects a row without navigating. Double-click or list Enter enters a folder, or confirms an eligible file. Folder mode confirms the selected folder, or the current location when no row is selected. The Open label names that target. File mode requires a selection; confirmation on a folder navigates there. Ineligible files are omitted. The footer shows the selected name and allowed file types. File/image confirmation is Select; output-folder confirmation is Select “name”, while folder opening remains Open “name”.
- The picker requests names, paths and kinds first (`metadata=0`), then fills dates and sizes for matching paths and kinds from a second listing. A late response cannot change the current directory or its membership. The listing and selection stay while the window redraws with the same allowed roots, such as an Explorer refresh. The current sort applies as values arrive. Large lists render a window of rows with their positions in the full list. Keyboard navigation uses the full sorted list.
- Folders, images and documents have their own icons and other files show `File`. A file that one plugin opens by default shows the icon of that plugin action, as [in the Explorer](editor-ux-shell-v1.md#explorer-file-type-icons). The icon follows the plugins of the Host the window lists; a window on another Host shows `File` (#2737).
- Starting places come from the Host (Home, Documents, drives, or allowed roots). The containing starting place is marked. Successful folder opening alone updates the existing recent preference; browsing changes no sidebar or document.
- <a id="shared-places-2748"></a>Every window lists favorites, then starting places, then recent folders, whichever screen opens it, including a detached window and a plugin's `pickPath`. The window takes favorites and recent folders itself, and an empty section has no heading. A folder that is already a favorite is left out of recent folders here, without changing the stored record. Both lists belong to the current Host: a window kept on another Host leaves them out. A restricted Host shows only recent folders inside its allowed roots. There, a path typed outside those roots is refused without a request; the Host decides every other location. A window narrowed on purpose, namely Assistant Add file under Favorite folders only or Read-only and the time series definition picker, lists its favorites once as starting places and has neither section. Synthetic folders, 1440px: plugin file choice in [light](assets/shared-places-2748/plugin-file-1440-light.png) and [dark](assets/shared-places-2748/plugin-file-1440-dark.png), workflow output path in [light](assets/shared-places-2748/output-1440-light.png) and [dark](assets/shared-places-2748/output-1440-dark.png).
- For [plugin screens](plugin-screens-v1.md#파일폴더-선택과-문서-열기), existing files and folders use Host places and the Host navigation boundary. An explicit starting folder takes precedence. Otherwise the default and `opened` start at the first favorite if available. With no favorite or with `host`, start at the places list. Changing favorites leaves the current picker open.
- Back/Forward keep dialog-local history. Up and breadcrumbs navigate within the Host/root boundary. Alt+Left/Right/Up are equivalent. Backspace in the list goes to the parent.
- The [time series definition picker](timeseries-viewer-v1.md) starts with a matching candidate selected when available. Its starting places are the opened folders, and it hides path editing, including Ctrl+L.
- The [Assistant](main-agent-v1.md) uses file mode. Full access starts in the active file's directory when available and offers Host places even with no opened folders. Favorite folders only and Read-only limit browsing to opened folders and disable Add file when none are open. Confirmation checks the listing again on the same Host. Picking a file leaves the sidebar unchanged.
- [New document](editor-ux-shell-v1.md#new-document-entry-553), [plugin new file](plugin-screens-v1.md#새-파일-위치와-이름-2098) and [Save as](editor-ux-shell-v1.md#save-as-775) show the same list inside one [save window](#save-window-2728).
- In pickers with path editing, click the empty address area or press Ctrl+L to edit the path. Typed prefixes filter candidates. Up/Down and Tab/Right retain completion. A complete name selects the exact spelling in the Host listing first. If there is no exact match, it uses the first case-insensitive match. Escape cancels address editing and returns to the list without closing the dialog. Enter navigates to a typed folder, or resolves a pasted file path to its containing folder and selects the file. Quoted paths are accepted. A folder path can still be opened directly once its listing resolves. Partial or nonexistent draft names have no footer target and disable confirmation. Enter still navigates and reports invalid paths in the list.
- Initial focus is the list. Focus is drawn on the active row, independently of selection, rather than around the entire list. Its single-selection listbox uses aria-activedescendant, arrow keys, Home/End, type-ahead and Enter. Metadata does not introduce interactive cells, so a grid's two-dimensional keyboard model is unnecessary. Tab follows navigation, places, list and footer controls. Column buttons sort name/date/size with aria-sort; folders always precede files. Sorting is local to one opening.
- <a id="new-folder-rule-2729"></a>A window that chooses a folder, or the place of a new file, has New folder whichever screen opens it, including a plugin's `pickPath({kind:"folder"})`. A window that chooses an existing file or image, and the time series definition picker with its fixed range, has none. The folder is made on the Host the window lists, within that Host's boundary. If the Explorer of the same Host has loaded the parent, it lists that parent again. Synthetic folders: [1440 light](assets/new-folder-2729/source-1440-light.png), [1440 dark](assets/new-folder-2729/source-1440-dark.png).
- New folder accepts a name in a row inside the list. While creation is pending, the current location and selection are held, and confirmation and dismissal are blocked. Only the opening that started creation applies the response. Success refreshes that location and selects the created folder without entering it. Escape first cancels naming. A rejected name stays in the input and its error attaches to that input. A failed Open or Select attaches to the confirmation button. Portable-name and overwrite rules remain in the Host contract.
- Reading, empty-folder and failure states for the current directory appear in the list area. A response for a previous directory is ignored. If a typed prefix matches no candidates, the list reports **No matches**. In folder mode, a folder that holds only files reports that it has no subfolders; the empty-folder message is reserved for a folder with no entries. Capture: [before](assets/folder-settings-text-1789/before-folder-1440-light-ko.png) / [after](assets/folder-settings-text-1789/after-folder-1440-light-ko.png). Out-of-root path errors remain visible. Cancel and dialog Escape leave the document/sidebar unchanged and restore the invoking control's focus. Pending operations prevent duplicate submission.
- Folder access, non-overlapping opened roots, restoration and recent preferences retain [the shell contract](editor-ux-shell-v1.md#non-overlapping-opened-folders-702) and ADR-0009. This is interface navigation; no Core operation or CLI command is introduced.

<a id="save-window-2728"></a>

## Save window

New document, Save as, plugin new file and the [output path of a workflow's Assistant step](workflows-v1.md#editor의-업무-흐름) use one save window: the folder list above, and the name, location and actions below ([#2728](https://github.com/litzio/litzio/issues/2728)). Its list, navigation bar, starting places, keyboard and New folder are the same parts as the folder picker. The left column follows [the same rule](#shared-places-2748). A restricted Host shows only its allowed roots and keeps the same navigation boundary and out-of-root message as the folder picker.

- Initial focus is the name input. The window starts in the form's folder, or at Host places when there is none.
- The file goes into the folder selected with one click, or into the folder being viewed when none is selected. **Location** below the list always names that folder (full path in `title`). Before the first listing arrives, the window can still create in its starting folder with Enter. With no starting folder, creation waits for a folder. When the viewed folder cannot be listed, such as one outside the Host boundary, creation is off. While the path is being edited, the location is the folder the list shows for the typed path, even before Enter; while that folder is being read or cannot be read, there is no location and creation is off.
- Files are listed in muted text. Clicking a file with the form's extension puts its name in the name input. Other files leave the name unchanged. An existing name is still refused by the Host with its error on the name input; nothing is overwritten. The workflow output path has no fixed extension, so any file lends its name, and an existing name is accepted because only the path is filled in ([1440 light](assets/new-folder-2729/output-1440-light.png)).
- List Enter or double-click enters a folder. On a file it does nothing; Enter in the name input creates.
- Escape while naming a new folder or editing the path cancels only that. Otherwise Escape and Cancel close the window.
- Creating or selecting a folder changes neither favorites nor recent folders.
- Save as for a document that must stay in its folder keeps the small form with a fixed location ([Save as](editor-ux-shell-v1.md#save-as-775)).

Synthetic folders, 1440px: [1920 light](assets/save-window-2728/new-1920-light.png), [folder selected](assets/save-window-2728/folder-selected-1440-light.png), [name conflict light](assets/save-window-2728/conflict-1440-light.png) / [dark](assets/save-window-2728/conflict-1440-dark.png), [Save as](assets/save-window-2728/save-as-1440-light.png), [plugin new file with other files](assets/save-window-2728/plugin-circuit-1440-light.png). New document and plugin new file in both themes and 640px are in [plugin screens](plugin-screens-v1.md#새-파일-위치와-이름-2098).

<a id="active-image-preview-480"></a>

## Choosing an image

Figure image choice reuses the identical layout and lists the existing supported image types. Only the selected image is previewed, through `/api/file-preview`; no thumbnails or new endpoint are added. The preview is on the right, retaining list height and intrinsic image proportions. Failed/late previews do not block selection or replace a newer selection. The footer explains that supported images which cannot be linked by relative path are copied to `assets/`. SVG can only be linked. Host linking/copying rules follow [image choice](filesystem-host-boundary-v1.md#image-choice-v1-208).

## Visual reference

The shared component is rendered with synthetic Host paths and entries for manual comparison. These captures establish layout, not real-file/plugin workflow acceptance. The PDF sample supplies only the screen's opened Root and no recent folders. The existing browser scenarios exercise those integrations separately. Windows persistent Chrome, Korean UI, 900px height; the approved static mockup was reviewed in folder/file/empty states and both themes. Product tokens take precedence over mockup values.

| State | 1440 light | 1440 dark | 640 light |
| --- | --- | --- | --- |
| Selected folder | [1440 light](assets/file-dialog-1676/folder-1440-light.png) | [1440 dark](assets/file-dialog-1676/folder-1440-dark.png) | [640 light](assets/file-dialog-1676/folder-640-light.png) |
| Selected PDF | [1440 light](assets/file-dialog-1676/file-1440-light.png) | [1440 dark](assets/file-dialog-1676/file-1440-dark.png) | [640 light](assets/file-dialog-1676/file-640-light.png) |
| Image preview | [1440 light](assets/file-dialog-1676/image-1440-light.png) | [1440 dark](assets/file-dialog-1676/image-1440-dark.png) | [640 light](assets/file-dialog-1676/image-640-light.png) |
| Empty folder | [1440 light](assets/file-dialog-1676/empty-1440-light.png) | [1440 dark](assets/file-dialog-1676/empty-1440-dark.png) | [640 light](assets/file-dialog-1676/empty-640-light.png) |
| Address editing | [1440 light](assets/file-dialog-1676/path-1440-light.png) | [1440 dark](assets/file-dialog-1676/path-1440-dark.png) | [640 light](assets/file-dialog-1676/path-640-light.png) |
| New folder name | [1440 light](assets/file-dialog-1676/new-folder-1440-light.png) | [1440 dark](assets/file-dialog-1676/new-folder-1440-dark.png) | [640 light](assets/file-dialog-1676/new-folder-640-light.png) |

## Exclusions

No native picker, upload, rename/delete/move, tree inside the dialog, search, watcher, workspace file,
new persistence service or other file-picker UI. Copying is limited to the image choice above. (Each opened folder is shown as a lazily listed tree in the sidebar; see
[Folder listing v1](filesystem-host-boundary-v1.md#folder-listing-v1-112).) No CLI parity command:
choosing a folder is interface/Host navigation, not a document semantic operation.

## New document in a sidebar folder

The opened folder heading's `+` creates at that root. New document… in a
folder menu creates inside the folder that opened the menu. The Explorer expands
the destination and focuses a name input above its first child. It adds `.md` if
omitted and rejects separators and `.`/`..`. The Host creates the canonical empty
document exclusively. Success lists the new document, opens its tab and focuses
its first paragraph. Existing sessions and drafts stay open.

[Explorer name input](editor-ux-shell-v1.md#explorer-name-input-2409) defines
cancellation, focus and field feedback. Start-screen, empty Explorer and command
center entry points use the [New document dialog](editor-ux-shell-v1.md#new-document-entry-553).

한국어 새 문서 입력 화면은 [1440 밝음](assets/explorer-inline-2409/new-1440-light.png),
[1440 어두움](assets/explorer-inline-2409/new-1440-dark.png),
[1920 밝음](assets/explorer-inline-2409/new-1920-light.png),
[640 어두움](assets/explorer-inline-2409/new-640-dark.png)이다.

## New folder

Both Explorer and picker creation use [Host folder creation](filesystem-host-boundary-v1.md#folder-creation-v1)
with a single portable name. The Host rejects existing names, and the input rejects
separators and `.`/`..` before sending a request.

The Explorer's New folder… menu action expands its target and puts the name input
at the top of that folder's children. Success shows and focuses the created folder
row. The open document and its draft remain. The folder picker's New folder action
selects the new folder within the picker on success.

## Verification

The Host listing test covers browsing/crumbs; the Host creation test covers portable names, overwrite refusal and missing parents. The folder browser regression covers keyboard navigation, cancellation, recent-folder reload, quoted paths, errors, delayed responses, New folder in the picker and sidebar, and the sidebar/document flow. Preserve source fixtures when running these checks.

Future changes follow the [verification matrix](../../CONTRIBUTING.md#verification-matrix) and required CI. Keep the Host boundary, shell description and manual guide aligned, and close owned verification processes.

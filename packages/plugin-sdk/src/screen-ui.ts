import type { NodePath, machineNodes } from "@litzio/core";
import type { ScreenDocumentViewChange } from "./document-view-change.ts";
import type { PluginNotification } from "./index.ts";

export type ScreenContextMenuAction<Icon = unknown> = {
  id: string;
  label: string;
  icon: Icon;
  group?: string;
  visible?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  danger?: boolean;
  checked?: boolean;
} & (
  | { children?: undefined; run(): void }
  | { children: ScreenContextMenuAction<Icon>[]; run?(): void }
);

export type ScreenNotification = PluginNotification;

/** One top-level block of a Save the Host accepted: its nodes as `inspect --format json` lists them. */
export type ScreenDocumentSavedBlock = { path: NodePath; nodes: ReturnType<typeof machineNodes> };

export type ScreenDocumentViewState = {
  state: "loading" | "ready" | "error" | "stale-target" | "target-not-found";
  revision?: string;
  message?: string;
};
/** Content editing of one mounted DocumentView. revision is the latest saved revision this view read or saved. */
export type ScreenDocumentEditState = {
  state: "clean" | "unsaved" | "saving" | "failed" | "conflict";
  revision: string;
  message?: string;
};
/** Vertical CSS pixels relative to the visible content edge of this DocumentView. */
export type ScreenDocumentViewLayout = {
  revision?: string;
  height: number;
  blocks: { path: NodePath; top: number; bottom: number }[];
};
/** A change screen code is writing through the official write path, shown by the view first.
 * Set saved (the written revision) or failed (the reason) on the same request when the write ends. */
export type ScreenDocumentViewApply = {
  request: string | number;
  /** The saved revision the change starts from: the view's latest. */
  revision: string;
  change: ScreenDocumentViewChange;
  saved?: string;
  failed?: string;
};
/** pending: shown and waiting for the write; saved: the view now holds the written file;
 * failed: the view went back to its last saved state; refused: nothing was shown. */
export type ScreenDocumentApplyState = { request: string | number; state: "pending" | "saved" | "failed" | "refused"; revision: string; message?: string };
export interface ScreenDocumentViewProps {
  /** All scrolling and layout changes, once per frame only when changed. Empty while loading/error/stale. */
  onVisibleBlockLayoutChange?(layout: ScreenDocumentViewLayout): void;
  path: string;
  /** top places the target's top edge this many visible CSS px below the viewport content edge
   * (the onVisibleBlockLayoutChange origin), whether or not it is already visible.
   * With top, change request (e.g. a click count) to place an unchanged target again after user scrolling;
   * equal values never move the view, even as a new object. */
  target?: { revision: string; path: NodePath; highlight?: boolean; top?: number; request?: string | number };
  /** User scrolling only; top-level blocks, throttled with a final settled report. */
  onVisibleBlockChange?(block: { revision: string; path: NodePath }): void;
  /** Reports a simple primary click immediately. Double-click reports its first click once, not its second.
   * Drag selection, Shift+click, links, references and footnote numbers are not reported.
   * Target changes do not reread; reloadKey remounts the view and can clear text selection.
   * Prefer moving only external material from this callback.
   */
  onBlockClick?(block: { revision: string; path: NodePath }): void;
  /** Change to explicitly reread the saved file. Target changes never reread. */
  reloadKey?: string | number;
  /** Reflowing preview reduction, clamped to 0.4..1; defaults to 1. */
  scale?: number;
  /** Scroll viewport height in pixels (default 480), or fill a height set by the parent. */
  height?: number | "fill";
  label?: string;
  onStateChange?(state: ScreenDocumentViewState): void;
  /** Edit content inside the existing blocks: their number, order and kind (heading level,
   * Admonition kind) and table rows and columns stay. Saved through the official write path
   * when the edited block is left, focus leaves the view, Ctrl+S is pressed or an edit form applies. */
  editContent?: boolean;
  onEditStateChange?(state: ScreenDocumentEditState): void;
  /** Each Save this view made, once the Host accepted it. Paths of previousRevision stay valid for revision.
   * blocks: the top-level blocks this Save changed, as the Host read them from the accepted document
   * (document order; omitted when the Host could not describe the Save). */
  onSave?(save: { previousRevision: string; revision: string; blocks?: ScreenDocumentSavedBlock[] }): void;
  /** Show a change (documentViewChange) before its write; the view holds input and correspondences
   * until saved or failed. A new request value is a new change. */
  apply?: ScreenDocumentViewApply;
  onApplyStateChange?(state: ScreenDocumentApplyState): void;
}

export interface ScreenLinkedDocumentItem {
  id: string;
  label: string;
  path: NodePath;
  /** Boxes in the source scroll area's content coordinates, after source scaling (CSS px). */
  boxes: readonly { left: number; top: number; width: number; height: number }[];
  colorToken: `--id-color-${string}`;
}

export interface ScreenLinkedDocumentViewProps<SourceContent = unknown> {
  document: ScreenDocumentViewProps;
  /** Saved revision to which the item paths refer. */
  revision: string;
  source: SourceContent;
  sourceLabel: string;
  sourceRef?(viewport: HTMLDivElement | null): void;
  /** Scales source outline geometry, not the source content or supplied boxes. Defaults to 1. */
  sourceScale?: number;
  items: readonly ScreenLinkedDocumentItem[];
  selectedId?: string;
  onSelect(id: string): void;
}

export interface ScreenChartProps {
  title: string; data: Record<string, unknown>[]; xKey: string; yKey: string;
  kind?: "line" | "bar"; baseline?: number; showValues?: boolean; emptyMessage?: string;
}
export interface ScreenSelectProps {
  label: string; hideLabel?: boolean; compact?: boolean; value: string; onValueChange(value: string): void;
  options: {value: string; label: string}[]; disabled?: boolean; placeholder?: string;
}
export interface ScreenDialogProps<Content = unknown> {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  description?: string;
  children: Content;
  actions: Content;
  size?: "default" | "wide";
}

export type ScreenPopoverCloseReason = "escape" | "outside" | "focus" | "other";

export interface ScreenPopoverProps<Content = unknown> {
  anchor: Element | null;
  open: boolean;
  onOpenChange(open: boolean, reason: ScreenPopoverCloseReason): void;
  children: Content;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  compact?: boolean;
  label: string;
}
export interface ScreenSliderProps {
  label: string; value: number[]; onValueChange(value: number[]): void;
  min: number; max: number; step?: number; disabled?: boolean;
}
export interface ScreenSummaryProps { label: string; value: string | number; description?: string }
export interface ScreenCheckboxProps {
  label: string;
  checked: boolean;
  onCheckedChange(checked: boolean): void;
  disabled?: boolean;
  hideLabel?: boolean;
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}
export interface ScreenStatusProps<Label = string> {
  tone: "ok" | "progress" | "warning" | "error" | "neutral";
  label: Label;
  variant?: "pill" | "plain" | "tinted";
  hideIndicator?: boolean;
}

export interface ScreenItemListItem {
  id: string;
  label: string;
  /** Same tones as ui.Status; label is human language. */
  status?: { tone: "ok" | "progress" | "warning" | "error" | "neutral"; label: string };
  /** Short texts; the same index lines up in every row. Use null to leave a position empty. */
  details?: readonly (string | null)[];
  /** Group id from groups. */
  group?: string;
}
export interface ScreenItemListGroup { id: string; title: string; collapsed?: boolean }
export interface ScreenItemListProps {
  items: readonly ScreenItemListItem[];
  /** Shown in this order. Only the initial collapsed state is an input; the list remembers later changes. */
  groups?: readonly ScreenItemListGroup[];
  currentId?: string;
  onOpen(item: ScreenItemListItem): void;
  /** Keeps the status mark and its accessible name, hiding the status text when group titles already state it. */
  hideStatusLabel?: boolean;
}
/** The way back from a screen showing one item of a list; the plugin decides what returning shows. */
export interface ScreenLayoutBack {
  /** Name of the place to return to, such as the list. */
  label: string;
  onBack(): void;
  disabled?: boolean;
}
/** Shared by the client binding and bundled authoring guidance. No renderer dependency. */
export const SCREEN_UI = {
  Dialog: 'open:boolean, onOpenChange(open:boolean):void, title:string, description?:string, children:ReactNode, actions:ReactNode, size?:"default"|"wide". Shared modal with default initial focus and focus return. Escape, outside click and the close button all report false.',
  Popover: 'anchor:Element|null (including SVG), open:boolean, onOpenChange(open:boolean, reason:ScreenPopoverCloseReason):void, children:ReactNode, side?:"top"|"right"|"bottom"|"left" (default bottom), align?:"start"|"center"|"end" (default center), compact?:boolean, label:string (accessible name). Compact fits the content width and uses --space-1 for padding and gap. Shared viewport limits, scrolling, and collision handling apply; waits for a non-null anchor. Close reasons are "escape", "outside", "focus", or "other" (also for opening). Keep open true to reject a close request.',
  LinkedDocumentView: 'document:DocumentView props, revision:string (paths refer to this saved revision), source:ReactNode, sourceLabel:string, sourceRef?:(viewport:HTMLDivElement|null)=>void, sourceScale?:number (outline scale, defaults to 1), items:{id:string,label:string,path:top-level Core NodePath,boxes:{left:number,top:number,width:number,height:number}[],colorToken:--id-color-*}[], selectedId?:string, onSelect:(id:string)=>void. Supply source boxes in post-scale scroll content CSS px and mark named source buttons with data-linked-item={id}. Source buttons, mapped document blocks and pointer hit areas of bands report the item ID; document blocks also provide a named keyboard action. Set selectedId in your screen and use document.target or sourceRef to move either viewport; document.target.top = box.top - source scrollTop brings the document pair level with a chosen source box; increment document.target.request on each choice. Mapping and bands are only active for the saved revision. document.height: "fill" fills the parent height, including as a direct child of ScreenLayout with fillHeight. Narrow layouts stack the panes.',
  ContextMenu: 'trigger:ReactElement (focusable target), actions:{id:string,label:string,icon:ReactNode (null for text only),group?:string,visible?:boolean,disabled?:boolean,disabledReason?:string,danger?:boolean,children?:ScreenContextMenuAction[],checked?:boolean,run?():void}[], disabled?:boolean. Draws a separator between adjacent visible actions with different group values. Shared target menu: right-click, Shift+F10 or ContextMenu key; Escape/outside closes. SDK 0.56.0+: children opens a submenu instead of calling run (two submenu levels supported, parents without visible children hidden). Leaves require run. A boolean checked makes a controlled checkbox: run keeps menus open, supply updated checked values with stable ids. Other leaves close and restore trigger focus unless run moved it elsewhere.',
  DocumentView: 'path:string absolute path the screen\'s fixed Host allows (with SDK 0.62.0+, the opened folders do not limit it and removing a folder keeps the view and its edits); target?:{revision:string,path:Core NodePath,highlight?:boolean,top?:number,request?:string|number}; reloadKey?:string|number (change to reread saved file; with editContent, changes of reloadKey, path or editContent follow the same save-first rule below); height?:number|"fill" (480px by default; fill uses a height set by the parent); scale?:number (1; clamped to 0.4..1). Reduces text/images/tables/math with reflow at the view width; geometry remains viewport CSS pixels and the current top block is retained on scale changes. label?:string; onStateChange?:({state,revision?,message?})=>void. States: loading/ready/error/stale-target/target-not-found. onVisibleBlockChange?:({revision,path})=>void (user vertical scrolling only, at most every 100ms plus final settled value); onBlockClick?:({revision,path})=>void (simple primary click reported immediately; double-click reports first click once, not second; no drag selection, Shift+click, links, references or footnote numbers). Both report top-level Core paths and suppress stale snapshots. highlight:false aligns the target start to the viewport top without a highlight, including already visible targets. target.top places the target top that many visible CSS px below the viewport content top (same origin as onVisibleBlockLayoutChange top), visible or not, within the document scroll limits; differences up to 8px do not move; highlight then only changes the highlight and never scrolls, before or after user scrolling. It keeps the placement through layout and viewport size changes until the user scrolls. With top, a change of revision, path, top or request places the target again; equal values never move the view, even in a new object, so change request (e.g. a click count) to place the same target again after user scrolling. Programmatic movement and layout changes never emit scroll reports. onVisibleBlockLayoutChange?:({revision?:string,height:number,blocks:{path:Core NodePath,top:number,bottom:number}[]})=>void reports intersecting top-level blocks after any scrolling (including target) or layout change, at most once per animation frame and only when changed. Vertical CSS pixels relative to the viewport content top; partially visible blocks can extend outside 0..height. Loading/error/stale emits an empty list (revision omitted until loaded, height 0 without viewport). Use LinkedDocumentView to draw shared correspondence bands. Actual Litzio renderer, read-only unless editContent. Block and exact table-cell navigation/highlight (in a table with merged cells, a cell path names the column where the cell starts). Endnote definition paths reveal the definition; a paragraph path containing its call reveals that paragraph. Layout changes (math, image/font loading, width) keep the target visible until the user scrolls inside the view. A new path/revision/reloadKey resumes following. A mismatched revision never navigates/highlights. No polling or tab interaction. editContent?:boolean edits text, table cells, math, list items and captions in place; blocks keep their number, order and kind (heading level, Admonition kind) and tables their rows and columns. A table with merged cells, several header rows or cell blocks shows its spans, paragraphs and lists; the text of the paragraphs and list items in its cells is edited in place, while its grid and the paragraphs and list items of each cell stay. Refused changes (splitting, merging, adding, removing or changing blocks) leave the document unchanged with a short notice. There is no separate edit button. The view saves through the official revision-checked write path when the user leaves the edited top-level block, moves focus out of the view, presses Ctrl+S or applies an edit form (document tabs save only on Ctrl+S); one Save at a time. onEditStateChange?:({state:"clean"|"unsaved"|"saving"|"failed"|"conflict",revision:string,message?:string})=>void. onSave?:({previousRevision,revision,blocks?})=>void after each accepted Save; blocks lists the top-level blocks that Save changed as {path,nodes}, nodes being the accepted document nodes in the inspect --format json shape (omitted if the Host could not describe it), so keeping correspondences needs no reread. If the Host check that follows a quick Save corrects or refuses it, onStateChange reports the new or previous revision as for any other change; read the saved document then. When the view turns to conflict, do not use blocks received before it: realign from the revision onStateChange reports after reading again. apply?:{request,revision,change,saved?,failed?} shows a change screen code is writing itself (writeDocument in its Node code) before the write ends: change comes from documentViewChange(before,after) of @litzio/plugin-sdk, revision is the latest saved revision of the view. The view replaces only the changed blocks, holds input and pauses targets, highlights, reports and LinkedDocumentView bands, and reports onApplyStateChange?:({request,state,revision,message?}) pending. Set saved to the written revision on the same request: the view reads that file in the background without being recreated and continues from it (state saved, revision); set failed to the reason: the view goes back to its last saved state and shows the reason (state failed). It refuses (state refused, nothing shown) while loading, with unsaved or saving edits, for another revision or while another change is pending; reread with reloadKey after such a write. An input method composition delays the change until it ends. Removing apply before the outcome puts the view back; a new request while one waits is refused and the shown change keeps waiting for the outcome on its own request. Saving never recreates the view: paths stay the same, and target.revision, LinkedDocumentView revision and reports keep working with any revision this view saved; reports carry the latest revision. A file changed elsewhere gives conflict: edits stay, nothing is overwritten, and the view offers reading again (discarding the edits). A reloadKey, path or editContent change while edits are unsaved saves first and reads again only if that Save succeeds; after editContent is turned off, targets of the revisions this view saved stay valid while the file is still at its last Save. A document without blocks takes no input. Endnote references cannot be added, removed or moved: every paragraph, cell, caption or list item keeps its endnote reference labels as read; the text around them and endnote text stay editable. Saves keep top-level structure, but screens that keep correspondences must not rely on it: check block kinds in the nodes of blocks when given, and read the saved document when blocks is omitted or a correction or refusal changed the revision.',
  Button: 'Standard button props; variant outline (default when omitted, subtle fill without a visible border)/default (explicit primary)/ghost/destructive, size default/sm/icon.',
  Checkbox: 'label:string, checked:boolean, onCheckedChange:(checked:boolean)=>void, disabled?:boolean, hideLabel?:boolean (visually hide the label in dense rows). Connect FieldError with id, aria-invalid and aria-describedby.',
  Textarea: 'Standard textarea props including rows and onChange; vertically resizable. Wrap in a visible label or match id to htmlFor. Connect FieldError via aria-invalid and aria-describedby as for Input.',
  Input: 'Standard input props; compact?:boolean uses --size-control-compact. Wrap in a visible label.',
  Select: 'label:string, value:string, onValueChange(value:string), options:{value:string,label:string}[], disabled?:boolean, placeholder?:string, compact?:boolean (uses --size-control-compact). Single selection with label above the control by default. hideLabel?:boolean visually hides the required accessible label for inline toolbar buttons and can be combined with compact.',
  FieldError: 'id:string from React.useId(), children?:string|null, side?:"bottom"|"top", portalContainer?:HTMLElement for a custom modal. Connect the input or action via aria-describedby. Set aria-invalid on rejected input. The popover uses no layout space.',
  InPlaceStatus: 'children (text and optional recovery action), tone?:"info"|"error"; render instead of the affected content in its existing slot, preserving its dimensions.',
  Notifications: 'items: readonly {id:string,message:string,severity:"info"|"warning"|"error"}[]; registers plain-text notifications in the window notification center without rendering screen content. Only non-empty string id/message are shown; other items are dropped.',
  DataTable: 'title:string, rows:object[], columns:string[], optional labels:{field:"Label"}, fields:{field:{type:"number"}}, rowKey:string (identity field), selectedKey?:string|number, onSelectRow?:(row)=>void. With onSelectRow, click or focus a row and press Enter/Space to select; links do not select. Caller owns selectedKey across sorting/filtering/pages.',
  ItemList: 'items:{id:string,label:string,status?:{tone:"ok"|"progress"|"warning"|"error"|"neutral",label:string},details?:(string|null)[],group?:string}[], groups?:{id:string,title:string,collapsed?:boolean}[] (shown in this order; collapsed is only the initial state), onOpen:(item)=>void, currentId?:string (currently open item, independent of focus), hideStatusLabel?:boolean. Rows of items people open, such as documents or tasks: status mark, name, then short details; use ui.DataTable instead for data compared by value. The same details index lines up in every row; use null for an empty position. Whole rows open on click or Enter; Arrow keys/Home/End move between rows and group titles. Group titles collapse and show the item count while collapsed. Items without a known group come first, untitled. hideStatusLabel keeps the mark and its accessible name when group titles already state the status. Renders nothing when items is empty; show ui.EmptyState yourself. Fills its parent width; narrow parents move details below the name.',
  Row: 'label:ReactNode, description?:ReactNode, children:ReactNode, kind?:"item"|"fact" (item by default). Name left, values/controls right; stacks in narrow containers. fact is a semantic definition pair; use code for paths/identifiers.',
  Section: 'title:string, description?:string, children:ReactNode. Group multiple Rows; description only when it changes the result. Do not repeat an item name or wrap a single item.',
  Status: 'tone:"ok"|"progress"|"warning"|"error"|"neutral", label:string, variant?:"pill"|"plain"|"tinted" (pill by default, tinted for a subtle status-colored fill), hideIndicator?:boolean (false by default; omit the indicator for quiet completed work). Human language only, never raw state identifiers. Only pill uses the quiet surface. Plain has no fill. ok uses a success-colored dot, progress uses an accent-colored spinning open ring (static with reduced motion); usable in header or body.',
  Steps: 'steps:string[], current:number (zero based). Display-only ordered list, aria-current="step" on current item.',
  EmptyState: 'title:string, optional description:string, action:ReactNode. One next action, usually a default Button.',
  Progress: 'optional value:number (0..1; omitted for indeterminate), label:string. Native progressbar with accent color.',
  ScreenLayout: 'children, optional details:string, description:string, status:ReactNode, actions:ReactNode, back:{label:string,onBack():void,disabled?:boolean}, width:"full"|"narrow" (full by default); title:string accepted but not rendered. Frame owns title and the one-row sticky header; details/description/status/actions appear there. details is short information about what the screen shows, such as a file name and page count, in small muted text after the title; description appears behind an info button beside it on hover and keyboard focus, so keep the screen usable without reading it. A long title or details is shortened to one line. back draws an arrow button at the header start, before the title and the other header controls, named and hinted with the place to return to; onBack decides what to show. narrow centers a reading-width body. With fillHeight?:boolean (default false) on the root ScreenLayout, the remaining tab space is a bounded flex column; use flex:1 and min-height:0 for your panes and give each pane its own scroll area.',
  Toolbar: 'children, optional label:string. Wrapping row aligned to the bottom of labeled inputs; buttons and inputs keep content width. Use separate toolbars for controls and summaries.',
  SummaryCard: 'label:string, value:string|number, optional description:string. Group cards in a separate Toolbar, away from controls; cards share height.',
  Slider: 'label:string, value:number[], onValueChange(values:number[]), min:number, max:number, optional step:number, disabled:boolean. One value selects a number; two select a range. Each thumb is keyboard accessible.',
  Chart: 'title:string, data:object[], xKey:string, yKey:string, optional kind:"line"|"bar" (line), baseline:number, showValues:boolean (true), emptyMessage:string. Full width, token colors, hover and keyboard values. Slice data with Slider for zoom.',
} as const;

function component(name: keyof typeof SCREEN_UI) {
  const props = SCREEN_UI[name].replace(/\. (?=[A-Z]|[a-zA-Z]+\??:)/g, ".\n- ");
  return `### ui.${name}\n\n- ${props}`;
}

const { DocumentView, LinkedDocumentView, ScreenLayout, ...controls } = SCREEN_UI;

export const SCREEN_UI_GUIDANCE = `# Screens

Choose layout, coordinates, dimensions and data colors for the task. Use familiar shared parts where they fit, custom React, CSS, SVG, Canvas or bundled libraries where needed.
- Always use ui.ScreenLayout. The frame owns title, sticky header, outer padding, background and scrolling. Start with the work. No second title, intro, page padding, max-width or centering wrapper, or nested cards.
- Show the subject, state and actions. Put brief help and sample notices in description (hover/focus). Inline guidance only when it changes the next action.
- Inherit fonts. Use spacing tokens and --id-color-* for backgrounds (including canvas and cards), borders and text, even SVG fill/stroke. Check both themes.
- Scope CSS including library styles under your plugin root to protect other screens. Prefix every class (my-plugin-list, never list) to avoid collisions with global app styles.

Possible layouts, freely adaptable:
- List + editor: fillHeight flex row, fixed-width navigation left, flexible details right, each scrolling independently.
- Comparison: link pane scrolling. Visually mark added, changed and removed rows or cells alongside labels. Right-align numbers.
- Diagram: SVG or Canvas owns pan and zoom, shared tools stay fixed.
- Long job: keep progress visible above scrollable run history.

${component("ScreenLayout")}

## Tabs and channels

- One workflow can share a tab across regions. Split screens for independent placement.
- Keep the main entry in screen.
- With SDK 0.34.0 or later, add optional screens such as [{id:"waveform",title:"Waveform",icon:"ChartColumn",entry:"waveform.jsx"}].
- With SDK 0.63.0 or later, icon can be any Lucide icon name such as "AudioWaveform"; earlier SDKs reject names other than LayoutDashboard, Table, ChartColumn, FileText and Folder.
- Only main appears in the activity bar.
- From a screen, openScreen("waveform", {beside: true}) uses another document group when space permits and returns whether it accepted the request.
- With SDK 0.44.0 or later, openScreen("waveform", {beside: true, file: fileOpen.path}) opens or activates a tab for that screen and file.
- Pass an absolute Host path, inside the opened folders or not (outside them, SDK 0.62.0+), in the same form as setCurrentFile.
- Use the exact path Litzio provides in fileOpen.path, currentFileRevision.path or a pickPath result.
- A drive or UNC path differing only by ASCII letter case from an open tab's file of the same screen reuses that tab; any other difference, including other letters' case and every difference in a path starting with /, identifies a different file tab.
- An invalid path returns false.
- The target receives fileOpen with the path, a request number and actionId set to the empty string.
- SDK 0.34 through 0.43 ignore file and open the single fileless tab for that screen.
- If the workflow requires per-file tabs, state SDK 0.44.0+ in the manifest description and release instructions and publish with --min-sdk 0.44.0 or higher.
- Keep data in one place (Node processing, storage, or a file).
- Post only a change signal such as channel.post({type:"updated"}).
- Each screen reads the current data on mount and again on a signal via channel.subscribe(handler).
- Return its unsubscribe function from the React effect.
- Signals use at most 4 KiB of UTF-8 JSON and reach other open screens of the same plugin revision on the same Host connection, including detached windows.
- Moving a screen to another window mounts it again.
- With Host SDK 0.42.0 or later, Node processing can use await context.postScreenSignal?.({type:"view-changed"}) after saving shared state.
- Screen code uses the same channel.subscribe(handler).
- Signals are transient.
- Keep the optional call for Host SDK 0.41 and earlier.
- Publish with --min-sdk 0.42.0 or higher if live updates from processing code are required.
With SDK 0.38.0 or later, Screen receives language ("ko" or "en", SDK type ScreenLanguage) from the current Litzio window. Language changes update the prop and preserve screen state. Keep translations in the plugin and display English if the value is missing on older Litzio or unrecognized.

## Host actions

Host actions: use pickPath instead of native file inputs, destructive buttons with confirm() for dangerous actions, and saveDocument for new Litzio documents.
- Screen also receives confirm({title:string,message?:string,confirmLabel:string}) -> Promise<boolean>.
- This is a destructive confirmation dialog, initially focused on Cancel.
- Cancel/Escape returns false, confirm returns true.
- Reload/unmount rejects pending confirmation with AbortError, like pickPath.
- Handle AbortError on cancellation and report other action failures with ui.Notifications.

## Feedback

- Use ui.ContextMenu for target menus. Use shared feedback and overlays, never custom toasts or portals.
- For rejected input or failed dialog actions connect ui.FieldError via React.useId(): <ui.Input aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}/><ui.FieldError id={errorId}>{error}</ui.FieldError>.
- Append to existing help IDs while invalid.
- For custom/native dialogs pass the container as portalContainer.
- ui.InPlaceStatus replaces loading, failed, empty or disconnected content in place. Keep recovery actions. FieldError and InPlaceStatus need SDK 0.35.0+. State it in manifest description and release instructions and publish with --min-sdk 0.35.0 or higher.
- Size the count and status columns for the longest localized values. Overlay both button labels in one grid cell and hide the inactive label from assistive technology. Example inside Screen with existing input and load state:

~~~jsx
const errorId = React.useId();
return <>
  <label>Limit<ui.Input value={value} onChange={e => setValue(e.target.value)}
    aria-invalid={!!error} aria-describedby={error ? errorId : undefined} /></label>
  <ui.FieldError id={errorId}>{error}</ui.FieldError>
  <div style={{display:"grid",gridTemplateColumns:"8ch 10em auto",justifyContent:"start",alignItems:"center"}}>
    <output>{count}</output><span role="status">{busy ? "Loading…" : "Ready"}</span>
    <ui.Button disabled={busy || !!error} onClick={load}>
      <span style={{display:"grid"}}>
        <span style={{gridArea:"1/1",visibility:busy?"hidden":"visible"}} aria-hidden={busy}>Load</span>
        <span style={{gridArea:"1/1",visibility:busy?"visible":"hidden"}} aria-hidden={!busy}>Loading…</span>
      </span>
    </ui.Button>
  </div>
  <div style={{height:"8em",overflow:"auto"}}>
    {busy ? <ui.InPlaceStatus>Loading…</ui.InPlaceStatus> : results}
  </div>
</>;
~~~

- Keep ui.Notifications in screen state for action results and background updates.
- Reuse IDs only for the same cause, even after dismissal.
- Remove resolved items.
- Replace a previous refusal of the same kind with a new ID ("reject:"+kind+":"+sequence).
- Separate warnings ("start:"+runId) from failures ("fail:"+runId).
- The center supplies the screen name.
- Unmount clears the source, so notifications survive reload only if still mounted.
- State SDK 0.23.0+ in manifest description and release instructions, 0.33.0+ for info (bell only).
Example inside Screen for reporting an action failure:
\`\`\`jsx
const sequence=React.useRef(0), [items,setItems]=React.useState([]);
const [result,setResult]=React.useState(""); // load returns text
const report=error=>setItems([{id:"load:"+ ++sequence.current,message:error.message,severity:"error"}]);
return <ui.ScreenLayout description="Load the latest task" actions={<ui.Button variant="default" onClick={()=>invoke("load").then(setResult).catch(report)}>Load</ui.Button>}>
  <ui.Notifications items={items}/>
  {result}
</ui.ScreenLayout>;
\`\`\`

# Controls

## Theme and scoped styles

- Customize layout, geometry and data colors.
- Inherit background and font.
- Use --id-color-* for surfaces, canvas, card backgrounds, borders and text.
- SVG fill/stroke accept var().
- For Canvas read getComputedStyle(canvas).getPropertyValue("--id-color-surface") and redraw on theme changes.
- Never use fixed light colors like #fff or unknown tokens like --foreground or --muted for these, including SVG fill/stroke and card backgrounds.
Tokens: --id-color-text, --id-color-text-muted, --id-color-accent, --shadow-overlay, --id-radius-md, --space-3, --font-size-sm, --duration-fast, --ease-motion.
\`\`\`css
.my-plugin-aside { background:var(--id-color-surface-muted); border:var(--border-width) solid var(--id-color-border-subtle); }
.my-plugin-selected { background:color-mix(in srgb,var(--id-color-accent) 12%,var(--id-color-surface)); }
.my-plugin-added { --diff:var(--id-color-success); } .my-plugin-changed { --diff:var(--id-color-warning); } .my-plugin-removed { --diff:var(--id-color-danger); }
.my-plugin-diff { background:color-mix(in srgb,var(--diff) 12%,var(--id-color-surface)); }
\`\`\`

Shared component defaults when they fit:
- Checkbox, Textarea, ItemList.currentId and Status variant="tinted" require SDK 0.58.0 or later. Publish with --min-sdk 0.58.0 or higher.
- Use Checkbox for independent choices, Textarea for multiline input, ItemList.currentId for the open item (distinct from focus), tinted for a status-colored badge.
- ScreenLayout status for state, actions for primary controls, back for list return. Don't duplicate them.
- Group related ui.Row controls in ui.Section. Use ui.Progress with status text for long jobs.
- Prefer width="narrow" for sequential forms, full for splits, comparisons, canvases, tables and charts. Use fillHeight for independently scrolling panes.
- Use ui.Button for actions, never bare <button>. Use content-width secondary buttons for most actions and variant="default" for one primary action per area. Keep passive counts visually distinct from buttons.
- ui.Select for ordinary single choices. Label forms/settings, use hideLabel only beside toolbar buttons and give empty choices a placeholder.
- Keep main actions visible outside menus.
- Prefer ui.ItemList for simple openable lists and ui.DataTable for standard sortable, filterable data. For inline diffs, custom cells or spatial layouts, build token-styled lists or tables with keyboard navigation.
- Use h2–h4 only for subsections.
- Keep ui.DataTable at default density with minWidth:0 for internal scrolling. Set numeric fields to type:"number".
- ui.Toolbar for controls, another for summaries. Omit unnecessary toolbars and cards in split, comparison or canvas layouts. Native inputs inherit the accent.
- Use ui.Dialog for a separate form and ui.Popover for a short edit beside its target.
- Both support ui.FieldError without a portalContainer.
- When the screen tab is hidden, the surface stops receiving input and retains its draft for the return to the tab.
- Reload or unmount removes the surface.
- The screen owns open state.
- Require SDK 0.37.0 or later in the manifest description and release instructions and publish with --min-sdk 0.37.0 or higher.

${(Object.keys(controls) as (keyof typeof controls)[]).map(component).join("\n\n")}

# Files and unsaved changes

## Pick and open

- Screen also receives pickPath({kind:"pdf"|"folder"|"document"|"file",scope?:"opened"|"host",initialPath?,extensions?}) -> Promise<{path,kind}|null> and openDocument({path}) -> Promise<{status:"opened",path}|{status:"refused",path,message}>. initialPath is an absolute Host folder path.
- For the default or "opened" start, omit it or pass a nonempty path without . or .. components.
- For existing files and folders, scope:"host" starts at Host places (SDK 0.59.0+).
- With SDK 0.61.0+, the default scope "opened" starts at the first favorite or falls back to Host places.
- Both allow navigation anywhere within Host allowed roots. initialPath overrides either start.
- Use the absolute path with invoke, openDocument (.md), saveDocument (folder), openScreen or setCurrentFile, even without opened folders.
- Outside the opened folders, openDocument and saveDocument need SDK 0.61.0+, and openScreen, setCurrentFile and DocumentView need SDK 0.62.0+.
- Only an omitted folder defaults to the first opened folder.
- If neither is available, ask the user to choose a folder.
- State the minimum SDK in the manifest description and release instructions and publish with --min-sdk 0.59.0 or higher for scope, or --min-sdk 0.61.0 or higher to rely on unrestricted navigation within Host roots with the default or "opened" start or on selection surviving changes to favorites.
- Use the higher minimum above when passing paths outside the opened folders.
- Unknown scopes reject with Error.
- File selection or folder selection never opens another sidebar folder.
- For kind:"file", extensions is an optional array of dotted extensions (e.g. [".csv",".json"]), matched case-insensitively; omit it to list all files.
- Only file accepts extensions.
- File contents stay in Node: const picked=await pickPath({kind:"file",extensions:[".csv"]}); if(picked) await invoke("import",{path:picked.path}); User cancel returns null.
- Listing and confirmation errors are shown in the picker while selection stays pending.
- Duplicate requests and non-string initialPath values reject.
- Navigation errors appear in the picker.
- Reload, unmount or Host client replacement aborts selection with AbortError.
- Changing favorites leaves the current selection in place.
- Handle AbortError on cancellation and report other action failures with ui.Notifications. openDocument supports .md only, retains unsaved tabs and never moves to a target position.
- Example inside Screen: const picked=await pickPath({kind:"document"}); if(picked) { const opened=await openDocument({path:picked.path}); if(opened.status==="refused")setError(opened.message); }
- For a destination use pickPath({kind:"folder"}), then saveDocument({name:"result.md",authoring,folder:picked.path,open:true}); creation returns its receipt plus opening, whose refusal must never trigger recreating the document.

## New files

- For a new plugin file, pickPath({kind:"newFile",scope?:"opened"|"host",extension:".litzsim",defaultName:"circuit",title:"New circuit",initialPath?}) returns Promise<{path:string,kind:"newFile"}|null>.
- Requires Litzio with SDK 0.30.0 or later; state this in the plugin description and distribution notes.
- Use one dotted extension made of ASCII letters, digits, underscores or hyphens.
- Use saveDocument for .md. defaultName and the localized single-line title are optional.
- With SDK 0.62.0+, initialPath is an absolute Host folder and overrides scope.
- The default "opened" suggests the visible document folder within favorites or the first favorite.
- With no suggestion or scope:"host", the save window starts at Host places.
- Both allow any Host-permitted folder without adding favorites and keep the window open when favorites change.
- State SDK 0.62.0+ in the description and release notes and publish with --min-sdk 0.62.0 or higher when relying on these features.
- The form fixes the suffix and keeps an occupied name in the form with an error.
- Cancel the window to get null.
- Pass the returned path to Node invoke and create exclusively; the picker neither creates nor reserves the file.
- If exclusive creation reports a name conflict, surface it and let the user pick again with the previous folder and name.

## Current file

- With SDK 0.36.0 or later, Screen also receives setCurrentFile(path|null).
- When the screen picks or switches the one file it works on, call it: const picked=await pickPath({kind:"file"}); if(picked) setCurrentFile(picked.path); While the screen tab is active, the assistant receives this file as the viewed document and its panel shows the file name.
- The initial value is fileOpen.path when provided.
- Pass an absolute Host path (drive, UNC or starting with /, without . or .. segments), inside the opened folders or not (outside them, SDK 0.62.0+), or null to clear; other values throw an Error.
- A drive or UNC path is spelled with \\ separators; a path starting with / splits on / only and keeps \\ as part of a name.
- Litzio does not check the file then: the assistant receives it only after the Host has checked it against its file policy (--root, allowed roots, a link's real destination) and read the file.
- The value belongs to the tab and ends when the tab closes; calls after reload/unmount are ignored.
- State SDK 0.36.0+ in the manifest description and release instructions.
- With SDK 0.41.0 or later, Screen also receives optional currentFileRevision ({path,revision}, SDK type ScreenFileRevision).
- It reports the latest observed saved state of the file, including the first observation and the screen's own saves.
- A null revision means the file could not be read.
- Compare each new observation with the last read or successful save for that path.
- When starting a save, retain that revision even before the first observation.
- Defer new observations until the save receipt, then compare with both the starting revision and the saved revision.
- A dirty screen should preserve its edits and report the external change.
- Older clients may omit the prop.
- Read it as currentFileRevision?.revision.

## Tab close

- With SDK 0.40.0 or later, Screen receives setUnsaved (SDK type ScreenSetUnsaved).
- Report true when the screen has unsaved edits and false after saving or reverting them.
- With SDK 0.46.0 or later, setUnsaved(true, { save }) offers Save, Don't save and Cancel when closing a tab.
- Use the latest save callback, returning true or Promise<boolean> resolving to true on success, and false on cancellation or a handled failure.
- The screen owns the path picker, writing, handled errors and clearing unsaved state.
- Litzio closes the tab on true and keeps it open on false, a thrown exception or a rejected promise.
- Litzio reports exceptions and rejections in the notification center.
- Save has no time limit.
- The latest call applies to the mounted screen, even when its tab is hidden.
- False or a call without save clears the callback.
- Unmount/reload clears the report and ends any pending close confirmation; late results are ignored.
- Window exit, moving tabs and Explorer deletion use their existing protections.
- Save or discard changes before moving the screen to another window.
- Hosts using SDK 0.40 through 0.45 ignore the second argument and offer Discard changes and close and Cancel.
- For compatibility with Hosts using SDK 0.39 or earlier, call setUnsaved?.(dirty, { save }).
- State the minimum in the manifest description and release instructions. Publish with --min-sdk 0.40.0 or higher for unsaved protection, --min-sdk 0.46.0 or higher for close-time Save.

# Document views

Document view example (inside Screen):
\`\`\`jsx
const [read,setRead]=React.useState(), [reload,setReload]=React.useState(0);
<ui.DocumentView path={absoluteDocumentPath} target={targetFromInspect} reloadKey={reload} onStateChange={setRead} height={480} />;
\`\`\`
- For paired scrolling follow the active pane, ignoring delayed reports from the other.
- Use target={{revision,path,highlight:false}} to follow a source.
- Move only the source from onVisibleBlockChange or onBlockClick. reloadKey rereads externally changed files and may clear text selection.
- Read state.revision before setting targetFromInspect={revision:inspect.revision,path:inspect.nodes.find(n=>n.type==="cell").path}.
- Wide tables scroll internally and clip highlights there.
- Manual scrolling pauses following until target or reload changes.
- Stale targets report without navigating.
Mount only needed DocumentViews. Each has a snapshot and editor. One 407-block sample gives no performance guarantee for simultaneous views or packaged Desktop.

${component("DocumentView")}

${component("LinkedDocumentView")}
`;

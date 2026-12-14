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
  DocumentView: 'path:string inside this screen\'s opened folders; target?:{revision:string,path:Core NodePath,highlight?:boolean,top?:number,request?:string|number}; reloadKey?:string|number (change to reread saved file; with editContent, changes of reloadKey, path or editContent follow the same save-first rule below); height?:number|"fill" (480px by default; fill uses a height set by the parent); scale?:number (1; clamped to 0.4..1). Reduces text/images/tables/math with reflow at the view width; geometry remains viewport CSS pixels and the current top block is retained on scale changes. label?:string; onStateChange?:({state,revision?,message?})=>void. States: loading/ready/error/stale-target/target-not-found. onVisibleBlockChange?:({revision,path})=>void (user vertical scrolling only, at most every 100ms plus final settled value); onBlockClick?:({revision,path})=>void (simple primary click reported immediately; double-click reports first click once, not second; no drag selection, Shift+click, links, references or footnote numbers). Both report top-level Core paths and suppress stale snapshots. highlight:false aligns the target start to the viewport top without a highlight, including already visible targets. target.top places the target top that many visible CSS px below the viewport content top (same origin as onVisibleBlockLayoutChange top), visible or not, within the document scroll limits; differences up to 8px do not move; highlight then only changes the highlight and never scrolls, before or after user scrolling. It keeps the placement through layout and viewport size changes until the user scrolls. With top, a change of revision, path, top or request places the target again; equal values never move the view, even in a new object, so change request (e.g. a click count) to place the same target again after user scrolling. Programmatic movement and layout changes never emit scroll reports. onVisibleBlockLayoutChange?:({revision?:string,height:number,blocks:{path:Core NodePath,top:number,bottom:number}[]})=>void reports intersecting top-level blocks after any scrolling (including target) or layout change, at most once per animation frame and only when changed. Vertical CSS pixels relative to the viewport content top; partially visible blocks can extend outside 0..height. Loading/error/stale emits an empty list (revision omitted until loaded, height 0 without viewport). Use LinkedDocumentView to draw shared correspondence bands. Actual Litzio renderer, read-only unless editContent. Block and exact table-cell navigation/highlight (in a table with merged cells, a cell path names the column where the cell starts). Endnote definition paths reveal the definition; a paragraph path containing its call reveals that paragraph. Layout changes (math, image/font loading, width) keep the target visible until the user scrolls inside the view. A new path/revision/reloadKey resumes following. A mismatched revision never navigates/highlights. No polling or tab interaction. editContent?:boolean edits text, table cells, math, list items and captions in place; blocks keep their number, order and kind (heading level, Admonition kind) and tables their rows and columns. A table with merged cells, several header rows or cell blocks shows its spans, paragraphs and lists; the text of the paragraphs and list items in its cells is edited in place, while its grid and the paragraphs and list items of each cell stay. Refused changes (splitting, merging, adding, removing or changing blocks) leave the document unchanged with a short notice. There is no separate edit button. The view saves through the official revision-checked write path when the user leaves the edited top-level block, moves focus out of the view, presses Ctrl+S or applies an edit form (document tabs save only on Ctrl+S); one Save at a time. onEditStateChange?:({state:"clean"|"unsaved"|"saving"|"failed"|"conflict",revision:string,message?:string})=>void. onSave?:({previousRevision,revision,blocks?})=>void after each accepted Save; blocks lists the top-level blocks that Save changed as {path,nodes}, nodes being the accepted document nodes in the inspect --format json shape (omitted if the Host could not describe it), so keeping correspondences needs no reread. If the Host check that follows a quick Save corrects or refuses it, onStateChange reports the new or previous revision as for any other change; read the saved document then. When the view turns to conflict, do not use blocks received before it: realign from the revision onStateChange reports after reading again. apply?:{request,revision,change,saved?,failed?} shows a change screen code is writing itself (writeDocument in its Node code) before the write ends: change comes from documentViewChange(before,after) of @litzio/plugin-sdk, revision is the latest saved revision of the view. The view replaces only the changed blocks, holds input and pauses targets, highlights, reports and LinkedDocumentView bands, and reports onApplyStateChange?:({request,state,revision,message?}) pending. Set saved to the written revision on the same request: the view reads that file in the background without being recreated and continues from it (state saved, revision); set failed to the reason: the view goes back to its last saved state and shows the reason (state failed). It refuses (state refused, nothing shown) while loading, with unsaved or saving edits, for another revision or while another change is pending; reread with reloadKey after such a write. An input method composition delays the change until it ends. Removing apply before the outcome puts the view back; a new request while one waits is refused and the shown change keeps waiting for the outcome on its own request. Saving never recreates the view: paths stay the same, and target.revision, LinkedDocumentView revision and reports keep working with any revision this view saved; reports carry the latest revision. A file changed elsewhere gives conflict: edits stay, nothing is overwritten, and the view offers reading again (discarding the edits). A reloadKey, path or editContent change while edits are unsaved saves first and reads again only if that Save succeeds; after editContent is turned off, targets of the revisions this view saved stay valid while the file is still at its last Save. A document without blocks takes no input. Endnote references cannot be added, removed or moved: every paragraph, cell, caption or list item keeps its endnote reference labels as read; the text around them and endnote text stay editable. Saves keep top-level structure, but screens that keep correspondences must not rely on it: check block kinds in the nodes of blocks when given, and read the saved document when blocks is omitted or a correction or refusal changed the revision.',
  Button: 'Standard button props; variant outline (when omitted)/default (explicit primary)/ghost/destructive, size default/sm/icon.',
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
  Status: 'tone:"ok"|"progress"|"warning"|"error"|"neutral", label:string, variant?:"pill"|"plain"|"tinted" (pill by default, tinted for a light status-colored fill), hideIndicator?:boolean (false by default; omit the indicator for quiet completed work). Human language only, never raw state identifiers. A label pill on a quiet surface; ok uses a success-colored dot, progress uses an accent-colored spinning open ring (static with reduced motion); usable in header or body.',
  Steps: 'steps:string[], current:number (zero based). Display-only ordered list, aria-current="step" on current item.',
  EmptyState: 'title:string, optional description:string, action:ReactNode. One next action, usually a default Button.',
  Progress: 'optional value:number (0..1; omitted for indeterminate), label:string. Native progressbar with accent color.',
  ScreenLayout: 'children, optional details:string, description:string, status:ReactNode, actions:ReactNode, back:{label:string,onBack():void,disabled?:boolean}, width:"full"|"narrow" (full by default); title:string accepted but not rendered. Frame owns title and the one-row sticky header; details/description/status/actions appear there. details is short information about what the screen shows, such as a file name and page count, in small muted text after the title; description appears behind an info button beside it on hover and keyboard focus, so keep the screen usable without reading it. A long title or details is shortened to one line. back draws an arrow button at the header start, before the title and the other header controls, named and hinted with the place to return to; onBack decides what to show. narrow centers a reading-width body. With fillHeight?:boolean (default false) on the root ScreenLayout, the remaining tab space is a bounded flex column; use flex:1 and min-height:0 for your panes and give each pane its own scroll area.',
  Toolbar: 'children, optional label:string. Wrapping row aligned to the bottom of labeled inputs; buttons and inputs keep content width. Use separate toolbars for controls and summaries.',
  SummaryCard: 'label:string, value:string|number, optional description:string. Group cards in a separate Toolbar, away from controls; cards share height.',
  Slider: 'label:string, value:number[], onValueChange(values:number[]), min:number, max:number, optional step:number, disabled:boolean. One value selects a number; two select a range. Each thumb is keyboard accessible.',
  Chart: 'title:string, data:object[], xKey:string, yKey:string, optional kind:"line"|"bar" (line), baseline:number, showValues:boolean (true), emptyMessage:string. Full width, token colors, hover and keyboard values. Slice data with Slider for zoom.',
} as const;

export const SCREEN_UI_GUIDANCE = Object.entries(SCREEN_UI).map(([name, props]) => `ui.${name}: ${props}`).join('\n') + `
- Use ui.Dialog for a separate form and ui.Popover for a short edit beside its target. Both support ui.FieldError without a portalContainer. When the screen tab is hidden, the surface stops receiving input and retains its draft for the return to the tab. Reload or unmount removes the surface. The screen owns open state. Require SDK 0.37.0 or later in the manifest description and release instructions and publish with --min-sdk 0.37.0 or higher.
Design rules:
- Start with one screen. Split screens only when users need both visible side by side and independently placed. Otherwise divide the work inside one screen.
- Keep the main entry in screen. With SDK 0.34.0 or later, add optional screens such as [{id:"waveform",title:"Waveform",icon:"ChartColumn",entry:"waveform.jsx"}]. Only main appears in the activity bar. From a screen, openScreen("waveform", {beside: true}) uses another document group when space permits and returns whether it accepted the request.
- With SDK 0.44.0 or later, openScreen("waveform", {beside: true, file: fileOpen.path}) opens or activates a tab for that screen and file. Pass an absolute Host path inside the screen's opened folders. Use the exact path Litzio provides in fileOpen.path, currentFileRevision.path or a pickPath result, since a differently cased spelling identifies a different file tab. An invalid path returns false. The target receives fileOpen with the path, a request number and actionId set to the empty string. SDK 0.34 through 0.43 ignore file and open the single fileless tab for that screen. If the workflow requires per-file tabs, state SDK 0.44.0+ in the manifest description and release instructions and publish with --min-sdk 0.44.0 or higher.
- Keep data in one place (Node processing, storage, or a file). Post only a change signal such as channel.post({type:"updated"}). Each screen reads the current data on mount and again on a signal via channel.subscribe(handler). Return its unsubscribe function from the React effect. Signals use at most 4 KiB of UTF-8 JSON and reach other open screens of the same plugin revision on the same Host connection, including detached windows. Moving a screen to another window mounts it again.
- With Host SDK 0.42.0 or later, Node processing can use await context.postScreenSignal?.({type:"updated"}) after saving shared state. Screen code uses the same channel.subscribe(handler). Signals are transient. Keep the optional call for Host SDK 0.41 and earlier. Publish with --min-sdk 0.42.0 or higher if live updates from processing code are required.
- The frame owns background, page padding and the screen title; do not add them yourself.
- For input validation and failures inside dialogs, attach ui.FieldError to the affected input or action via a unique React.useId(). Example: <ui.Input aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}/><ui.FieldError id={errorId}>{error}</ui.FieldError>. Preserve existing help IDs in aria-describedby; append the error ID while the error is present. Only an invalid input sets aria-invalid. For a modal with its own portal or a native dialog, pass its container element as portalContainer.
- For loading, error, empty or disconnected content, replace the content inside its existing region: <div style={{height:240}}>{problem ? <ui.InPlaceStatus tone="error">{problem}</ui.InPlaceStatus> : <Preview/>}</div>. Keep the region dimensions and any applicable recovery action. FieldError and InPlaceStatus require Litzio with SDK 0.35.0 or later. State the requirement in the manifest description and release instructions and publish with --min-sdk 0.35.0 or higher.
- Use ui.Notifications for action results and background updates. Pass plain text and keep the list in screen state. Reuse an ID only to update the same cause, including after dismissal. For a new edit refusal, remove the previous refusal of that kind and add a new ID (for example "reject:" + kind + ":" + sequence). For run-start warnings and run failures, use IDs such as "start:" + runId and "fail:" + runId. Remove resolved items from the list. The center supplies the screen name and removes the source on unmount, including after a reload that remounts the screen. A reload that keeps the screen mounted also keeps its notifications. This part requires Litzio with SDK 0.23.0 or later. The info severity requires SDK 0.33.0 or later and lights the bell without opening cards. State the requirement in the manifest description and release instructions.
- Put screen status and main actions in ScreenLayout status/actions, in the header; put short information about what the screen shows, such as a file name and page count, in details.
- A screen showing one item opened from a list gives the way back to the list with ScreenLayout back; do not add a separate button doing the same in actions.
- Use ui.Row for a name and value/control; ui.Section for several rows. Do not repeat group/item names or group a single item.
- Checkbox, Textarea, ItemList.currentId and Status variant="tinted" require SDK 0.58.0 or later. Publish with --min-sdk 0.58.0 or higher.
- Use ui.Status with human language, never raw status identifiers.
- Use ui.Steps for ordered work, ui.EmptyState for one next action when empty, and ui.Progress with status text for long work.
- Use width="narrow" for one-step-at-a-time work; full for tables and charts.
- Button defaults to outline; use variant="default" for only the screen's one main action.
- Use destructive buttons and confirm() for dangerous actions; do not build inline confirmation buttons.
- Choose files with pickPath; do not use native file inputs.
- Use ui.Select for choices instead of native select. hideLabel is only for toolbars alongside buttons; show labels in settings/forms. When no value is selected, supply a placeholder describing the choice.
- Menus are never the only entry to a main action; provide the same action as a screen button.
- Use ui.ItemList for items people open, such as documents or tasks, and ui.DataTable (row selection for picking a row) for data compared by value; do not stack buttons.
- Use shared parts for headings and summaries. Keep ordinary values and prose normal.
- Use ui.DataTable at default density, fitting content within the screen width; declare numeric columns with fields type:"number".
- Put controls in ui.Toolbar; group summary cards in a separate ui.Toolbar.
- Use token variables for colors and spacing, never arbitrary hex or px values.
- Native inputs inherit the accent color; do not set their colors.
Document view example (inside Screen):
const [read,setRead]=React.useState(), [reload,setReload]=React.useState(0);
<ui.DocumentView path={absoluteDocumentPath} target={targetFromInspect} reloadKey={reload} onStateChange={setRead} height={480} />;
For paired scroll panes, prefer the pane currently receiving user input and ignore delayed settled reports from the other pane until the user returns to it. Use target={{revision,path,highlight:false}} for following an external source; onVisibleBlockChange and onBlockClick report {revision,path} to move that source back. onBlockClick reports a simple primary click immediately; a double-click reports its first click once and not its second. Drag selection, Shift+click, links, references and footnote numbers are not reported. Target changes do not reread the snapshot; reloadKey remounts the view and can clear text selection, so prefer moving only external material from onBlockClick. Change reload to read an externally changed saved file. targetFromInspect is {revision:inspect.revision,path:inspect.nodes.find(n=>n.type==="cell").path}; that exact cell is highlighted. Wide tables reveal the cell using their own horizontal scroller and clip its highlight to that scroller. Manual horizontal or vertical scrolling pauses target following until the target or reload changes. A stale target is reported without navigation. Read state.revision before supplying new snapshot locators. DocumentView is bound to this screen's Host/opened folders and exposes saved revisions and the content-edit state described above. Use Screen's separate pickPath/openDocument actions for path selection and document tabs, and setUnsaved to report the screen's own edits.
Each mounted DocumentView reads its own saved snapshot and creates its own DocumentEditor/Tiptap instance, with separate read, rendering, layout and memory costs. Prefer mounting only the views currently needed. One fixed 407-block sample was measured; this is not a performance guarantee. Memory and responsiveness for several simultaneous views, including packaged Desktop, have not been verified.
Prefer these components; custom SVG/styles and external libraries remain allowed. Buttons use content width (Toolbar), not grid stretch. Inherit background and font. Color: var(--id-color-text), var(--id-color-text-muted), var(--id-color-accent), var(--id-color-danger), var(--id-color-success), var(--id-color-surface); SVG stroke/fill accept these same var() values. Motion uses var(--duration-fast), var(--duration-normal) and var(--ease-motion); do not set durations directly. Spacing: var(--space-2), var(--space-3), var(--space-4); typography: var(--font-size-sm), var(--font-size-xl). Keep charts full width and tables fitted to content within the screen width with minWidth:0; DataTable owns horizontal scroll. The work-tab frame owns title, padding, background and scrolling; ScreenLayout supplies header details/description/status/actions and body.
Use h2–h4 for in-screen subheadings to receive the default styling.
Screen also receives confirm({title:string,message?:string,confirmLabel:string}) -> Promise<boolean>. This is a destructive confirmation dialog, initially focused on Cancel. Cancel/Escape returns false, confirm returns true. Reload/unmount rejects pending confirmation with AbortError, like pickPath. Handle AbortError on cancellation and report other action failures with ui.Notifications.
Screen also receives pickPath({kind:"pdf"|"folder"|"document"|"file",initialPath?,extensions?}) -> Promise<{path,kind}|null> and openDocument({path}) -> Promise<{status:"opened",path}|{status:"refused",path,message}>. initialPath is a starting folder (default: first opened folder). Use only paths within this screen's opened folders. File selection or folder selection never opens another sidebar folder. For kind:"file", extensions is an optional array of dotted extensions (e.g. [".csv",".json"]), matched case-insensitively; omit it to list all files. Only file accepts extensions. File contents stay in Node: const picked=await pickPath({kind:"file",extensions:[".csv"]}); if(picked) await invoke("import",{path:picked.path}); User cancel returns null. Listing and confirmation errors are shown in the picker while selection stays pending. Invalid initial paths and duplicate requests reject. Reload/unmount or any opened-folder list change aborts pending selection with AbortError. Handle AbortError on cancellation and report other action failures with ui.Notifications. openDocument supports .md only, retains unsaved tabs and never moves to a target position. Example inside Screen: const picked=await pickPath({kind:"document"}); if(picked) { const opened=await openDocument({path:picked.path}); if(opened.status==="refused")setError(opened.message); } For a destination use pickPath({kind:"folder"}), then saveDocument({name:"result.md",authoring,folder:picked.path,open:true}); creation returns its receipt plus opening, whose refusal must never trigger recreating the document.
With SDK 0.36.0 or later, Screen also receives setCurrentFile(path|null). When the screen picks or switches the one file it works on, call it: const picked=await pickPath({kind:"file"}); if(picked) setCurrentFile(picked.path); While the screen tab is active, the assistant receives this file as the viewed document and its panel shows the file name. The initial value is fileOpen.path when provided. Pass an absolute path inside this screen's opened folders, or null to clear; other values throw an Error. The value belongs to the tab and ends when the tab closes; calls after reload/unmount are ignored. State SDK 0.36.0+ in the manifest description and release instructions.
With SDK 0.38.0 or later, Screen receives language ("ko" or "en", SDK type ScreenLanguage) from the current Litzio window. Language changes update the prop and preserve screen state. Keep translations in the plugin and display English if the value is missing on older Litzio or unrecognized.
With SDK 0.41.0 or later, Screen also receives optional currentFileRevision ({path,revision}, SDK type ScreenFileRevision). It reports the latest observed saved state of the file, including the first observation and the screen's own saves. A null revision means the file could not be read. Compare each new observation with the last read or successful save for that path. When starting a save, retain that revision even before the first observation. Defer new observations until the save receipt, then compare with both the starting revision and the saved revision. A dirty screen should preserve its edits and report the external change. Older clients may omit the prop. Read it as currentFileRevision?.revision.

With SDK 0.40.0 or later, Screen receives setUnsaved (SDK type ScreenSetUnsaved). Report true when the screen has unsaved edits and false after saving or reverting them. With SDK 0.46.0 or later, setUnsaved(true, { save }) offers Save, Don't save and Cancel when closing a tab. Use the latest save callback, returning true or Promise<boolean> resolving to true on success, and false on cancellation or a handled failure. The screen owns the path picker, writing, handled errors and clearing unsaved state. Litzio closes the tab on true and keeps it open on false, a thrown exception or a rejected promise. Litzio reports exceptions and rejections in the notification center. Save has no time limit. The latest call applies to the mounted screen, even when its tab is hidden. False or a call without save clears the callback. Unmount/reload clears the report and ends any pending close confirmation; late results are ignored. Window exit, moving tabs and Explorer deletion use their existing protections. Save or discard changes before moving the screen to another window.
Hosts using SDK 0.40 through 0.45 ignore the second argument and offer Discard changes and close and Cancel. For compatibility with Hosts using SDK 0.39 or earlier, call setUnsaved?.(dirty, { save }). State the required SDK minimum in the manifest description and release instructions and set --min-sdk to at least that version when publishing.
Opened-folder scope checks compare path strings, not the physical destination behind directory/file links (including junctions). This applies to pickPath, openDocument, saveDocument, openScreen's file option and setCurrentFile. The Host's allowed-Root real-path restriction still applies; the screen's opened-folder scope is not a security boundary.
For a new plugin file, pickPath({kind:"newFile",extension:".litzsim",defaultName:"circuit",title:"New circuit",initialPath?}) returns Promise<{path:string,kind:"newFile"}|null>. Requires Litzio with SDK 0.30.0 or later; state this in the plugin description and distribution notes. Use one dotted extension made of ASCII letters, digits, underscores or hyphens. Use saveDocument for .md. defaultName and the localized single-line title are optional. initialPath is an opened folder or a descendant; the default is the visible document's folder within the opened folders, or the first opened folder. With no opened folder, Litzio opens its folder chooser first and uses the chosen folder. The form fixes the suffix and keeps an occupied name in the form with an error. Cancel either dialog to get null. Pass the returned path to Node invoke and create exclusively; the picker neither creates nor reserves the file. If exclusive creation reports a name conflict, surface it and let the user pick again with the previous folder and name.
Example body (inside Screen with React/ui/invoke supplied):
const [kind,setKind]=React.useState("line");
const [rows,setRows]=React.useState([]), [items,setItems]=React.useState([]);
const sequence=React.useRef(0);
const load=()=>{
  const attempt=++sequence.current;
  setItems([]);
  invoke("load").then(rows=>{
    if (attempt===sequence.current) setRows(rows);
  }).catch(error=>{
    if (attempt===sequence.current) setItems([{id:"load:"+attempt,message:error.message,severity:"error"}]);
  });
};
return <ui.ScreenLayout description="Measurements over time" status={<ui.Status variant="plain" tone="neutral" label={rows.length ? "Loaded" : "Ready"}/>} actions={<ui.Button variant="default" onClick={load}>Load measurements</ui.Button>}>
  <ui.Notifications items={items}/>
  {!rows.length ? <ui.EmptyState title="Load measurements to begin"/> : <>
  <ui.Toolbar><ui.Select label="Chart" value={kind} options={[{value:"line",label:"Line"},{value:"bar",label:"Bar"}]} onValueChange={setKind}/></ui.Toolbar>
  <ui.Section title="Dataset"><ui.Row kind="fact" label="Records">{rows.length}</ui.Row><ui.Row kind="fact" label="Chart style">{kind === "line" ? "Line" : "Bar"}</ui.Row></ui.Section>
  <ui.Toolbar><ui.SummaryCard label="Total" value={rows.reduce((s,r)=>s+r.value,0)}/></ui.Toolbar>
  <ui.Chart kind={kind} title="Measurements" data={rows} xKey="time" yKey="value" baseline={15}/>
  <ui.DataTable title="Measurements" rows={rows} columns={["time","value"]} labels={{time:"Time",value:"Value"}} fields={{value:{type:"number"}}}/>
  </>}
</ui.ScreenLayout>;
`;

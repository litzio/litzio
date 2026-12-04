import { SAVE_SHORTCUT } from "../shortcuts.ts";
import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { operationText, type Operation } from "../operation.ts";
import { useEffect, useState, type ReactNode, type Ref } from "react";
import { ArrowLeftRight, ArrowLeftToLine, Check, Circle, Copy, Ellipsis, ExternalLink, FileDiff, FilePenLine, LoaderCircle, Maximize, PanelRight, PanelRightOpen, RotateCcw, StretchHorizontal, TriangleAlert } from "lucide-react";
import { ChoiceGroup } from "@/components/ui/choice-group.tsx";
import { Button } from "@/components/ui/button.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import type { DocumentView } from "./TopBar.tsx";
import type { OpenPluginFile, ViewFileAction } from "../views/view-file-actions.ts";
import { viewScreenIcon } from "../views/view-screen-icon.ts";
import { HighlightSetMenu } from "./HighlightSetMenu.tsx";

type PluginFileMenuProps = {
  documentPath?: string;
  pluginActions?: ViewFileAction[];
  onOpenPluginFile?: OpenPluginFile;
  onFullscreen?(): void;
};

export function TabFileMenu({ documentPath = "", pluginActions, onOpenPluginFile, onFullscreen, fileActionsRef, disabled, children }: PluginFileMenuProps & {
  fileActionsRef?: Ref<HTMLButtonElement>;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const label = i18n.t(children || pluginActions?.length ? "File actions" : "Tab actions");
  return <DropdownMenu>
    <DropdownMenuTrigger ref={fileActionsRef}
      render={<Button type="button" size="icon-sm" variant="ghost" aria-label={label} title={label} disabled={disabled} />}>
      <Ellipsis aria-hidden="true" />
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      {children}
      {onFullscreen ? <DropdownMenuItem onClick={onFullscreen}>
        <Maximize aria-hidden="true" />{i18n.t("View full screen")}
      </DropdownMenuItem> : null}
      {(children || onFullscreen) && pluginActions?.length ? <DropdownMenuSeparator /> : null}
      {pluginActions?.map(entry => {
        const Icon = viewScreenIcon(entry.action.icon);
        return <DropdownMenuItem key={entry.key} onClick={() => onOpenPluginFile?.(entry, documentPath)}>
          <Icon aria-hidden="true" />{entry.label}
        </DropdownMenuItem>;
      })}
    </DropdownMenuContent>
  </DropdownMenu>;
}

type DocumentActionsProps = PluginFileMenuProps & {
  textMode?: boolean;
  markdownText?: boolean;
  /** Fixed reading surfaces have no view, width or outline controls. */
  hideViewControls?: boolean;
  wide?: boolean;
  onToggleWide?(): void;
  status: Operation;
  unsaved?: boolean;
  draftNotice?: string;
  view: DocumentView;
  /** All views unavailable, e.g. no document or an operation in flight. */
  viewDisabled?: boolean;
  onViewChange(view: DocumentView): void;
  saveDisabled: boolean;
  onSave(): void;
  onCompare?(trigger?: HTMLElement): void;
  compareDisabled?: boolean;
  normalizationPending?: boolean;
  normalizationDetail?: string;
  normalizedLineCount?: number;
  onReload?(): void;
  reloadDisabled?: boolean;
  /** Copies the document's full path, for use in other tools. */
  onCopyPath?(): void;
  fileActionsRef?: Ref<HTMLButtonElement>;
  /** Whether the outline panel is shown. */
  outline?: boolean;
  onToggleOutline?(): void;
  outlineToggleRef?: Ref<HTMLButtonElement>;
  compact?: boolean;
  onOpenRight?(): void;
  onMove?(): void;
  onMoveToWindow?(): void;
  onReturnToMain?(): void;
  windowMoveDisabled?: boolean;
  openRightDisabled?: boolean;
  moveDisabled?: boolean;
  /** Present for documents that show highlight sets (#2020); opens their Settings. */
  onManageHighlights?(): void;
};

/** Actions and status of this tab row's active document. */
export function DocumentActions({
  documentPath, textMode, markdownText, hideViewControls, wide, onToggleWide, status, unsaved = false, draftNotice = "", view, viewDisabled, onViewChange, saveDisabled,
  onSave, onCompare, compareDisabled, normalizationPending, normalizationDetail, normalizedLineCount = 0,
  onReload, reloadDisabled, onCopyPath, fileActionsRef, pluginActions, onOpenPluginFile, onFullscreen,
  outline, onToggleOutline, outlineToggleRef, compact: groupCompact = false, onOpenRight, onMove, openRightDisabled, moveDisabled, onManageHighlights, onMoveToWindow, onReturnToMain, windowMoveDisabled,
}: DocumentActionsProps) {
  useTranslation();
  // Outline stays directly reachable, including the overlay's Escape/focus-return path.
  const [narrow, setNarrow] = useState(() => globalThis.matchMedia?.("(max-width: 64rem)").matches ?? false);
  const compact = groupCompact || narrow;
  useEffect(() => {
    const query = matchMedia("(max-width: 64rem)");
    const change = () => setNarrow(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  const idle = status === "ready" || status === "saved" || status === "saved-pending";
  const displayStatus = idle
    ? (unsaved ? i18n.t("Unsaved changes") : status === "ready" ? "" : operationText("saved"))
    : operationText(status);
  const normalizationReceipt = (status === "saved" || status === "saved-pending") && normalizedLineCount > 0
    ? i18n.t("Markdown lines normalized: {{lines}}", { lines: normalizedLineCount }) : "";
  const normalizationNotice = i18n.t("Saving will normalize Markdown.");
  const saving = status === "saving";
  const saveState = saving ? "saving" : unsaved ? "unsaved" : "clean";
  const saveVariant = saveState === "unsaved" ? "default" : "ghost";
  const saveLabel = (
    <>{i18n.t("Save")}{saving ? <LoaderCircle aria-hidden="true" className="top-bar-save-spinner motion-safe:animate-spin" /> : null}
    </>
  );
  const StatusIcon = idle ? (unsaved ? Circle : Check)
    : status.endsWith("failed") || status === "save-conflict" ? TriangleAlert : LoaderCircle;
  return (
    <div className="top-bar-actions" data-compact={compact || undefined}>
      {(!textMode || markdownText) && !hideViewControls ? <div className="top-bar-group" role="group" aria-label={i18n.t("View controls")}>
        <ChoiceGroup aria-label={i18n.t("Document view")} value={view} disabled={viewDisabled}
          onValueChange={onViewChange} options={[
            { value: "read", label: i18n.t("Read"), testId: "view-read" },
            { value: "visual", label: i18n.t(textMode ? "Text" : "Edit"), testId: "view-visual" },
            ...(!textMode ? [{ value: "source" as const, label: i18n.t("Source"), testId: "view-source" }] : []),
          ]} />
        {onToggleWide && !compact ? <Button type="button" size="icon-sm" variant="ghost" className="top-bar-toggle"
          aria-label={i18n.t("Wide document")} aria-pressed={wide} onClick={onToggleWide}
          title={`${i18n.t("Wide document")} — ${i18n.t("Remembered here; never saved in the document.")}`}>
          <StretchHorizontal aria-hidden="true" />
        </Button> : null}
        {onToggleOutline ? (
          <Button ref={outlineToggleRef} type="button" size="icon-sm" variant="ghost" className="top-bar-toggle" aria-label={i18n.t("Outline")}
            title={i18n.t("Outline")} aria-pressed={outline} onClick={onToggleOutline}>
            <PanelRight aria-hidden="true" />
          </Button>
        ) : null}
        {onManageHighlights && documentPath ? <HighlightSetMenu path={documentPath} compact={compact} onManage={onManageHighlights} /> : null}
      </div> : null}
      <div className="top-bar-group" role="group" aria-label={i18n.t("File actions")}>
        <Tooltip>
          <TooltipTrigger render={<p className="document-status status" data-testid="status" data-operation={status}
            role="status" tabIndex={normalizationReceipt ? 0 : undefined} title={normalizationReceipt ? undefined : displayStatus || undefined} />}>
            {displayStatus ? <><StatusIcon aria-hidden="true" className={unsaved && idle ? "document-status-dirty" : undefined} />
              <span className="sr-only">{displayStatus}</span></> : null}
          </TooltipTrigger>
          {normalizationReceipt ? <TooltipContent side="bottom">{normalizationReceipt}</TooltipContent> : null}
        </Tooltip>
        {draftNotice ? <Tooltip>
          <TooltipTrigger render={<span tabIndex={0} role="img" className="draft-indicator" data-compact={compact || undefined}
            data-testid="draft-indicator" aria-label={`${i18n.t("Unapplied draft")}. ${draftNotice}`} />}>
            <FilePenLine aria-hidden="true" /><span className="draft-indicator-label" aria-hidden="true">{i18n.t("Unapplied draft")}</span>
          </TooltipTrigger>
          <TooltipContent side="bottom" data-testid="draft-indicator-description">{draftNotice}</TooltipContent>
        </Tooltip> : null}
        {normalizationPending && onCompare ? <Tooltip>
          <TooltipTrigger render={<Button type="button" variant="ghost" size="icon-sm"
            aria-label={`${normalizationNotice} ${i18n.t("Changes before saving")}`}
            disabled={compareDisabled} onClick={event => onCompare(event.currentTarget)} />}>
            <FileDiff aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent side="bottom">{normalizationNotice}{normalizationDetail ? ` ${normalizationDetail}` : ""}</TooltipContent>
        </Tooltip> : null}
          <Button type="button" variant={saveVariant} className="top-bar-save" data-save-state={saveState}
            aria-busy={saving || undefined} onClick={onSave} disabled={saveDisabled} data-testid="save"
            title={i18n.t("Save ({{shortcut}})", { shortcut: SAVE_SHORTCUT.label })} aria-keyshortcuts={SAVE_SHORTCUT.aria}>
            {saveLabel}
          </Button>
        {onReload ? (
          <TabFileMenu fileActionsRef={fileActionsRef} documentPath={documentPath} pluginActions={pluginActions} onOpenPluginFile={onOpenPluginFile} onFullscreen={onFullscreen}
            disabled={reloadDisabled && !(compact && onToggleWide)}>
              {compact && onToggleWide ? <DropdownMenuItem role="menuitemcheckbox" aria-checked={wide} onClick={onToggleWide}>
                <StretchHorizontal aria-hidden="true" />{i18n.t("Wide document")}</DropdownMenuItem> : null}
              {onOpenRight ? <DropdownMenuItem onClick={onOpenRight} disabled={openRightDisabled}>
                <PanelRightOpen aria-hidden="true" />{i18n.t("Open to the right")}</DropdownMenuItem> : null}
              {onMove ? <DropdownMenuItem onClick={onMove} disabled={moveDisabled}>
                <ArrowLeftRight aria-hidden="true" />{i18n.t("Move to other group")}</DropdownMenuItem> : null}
              {onMoveToWindow ? <DropdownMenuItem onClick={onMoveToWindow} disabled={windowMoveDisabled}>
                <ExternalLink aria-hidden="true" />{i18n.t("Move to new window")}</DropdownMenuItem> : null}
              {onReturnToMain ? <DropdownMenuItem onClick={onReturnToMain} disabled={windowMoveDisabled}>
                <ArrowLeftToLine aria-hidden="true" />{i18n.t("Return to main window")}</DropdownMenuItem> : null}
              {onCompare ? <DropdownMenuItem onClick={() => onCompare()} disabled={compareDisabled}>
                <FileDiff aria-hidden="true" />{i18n.t("Changes before saving")}</DropdownMenuItem> : null}
              <DropdownMenuItem onClick={onReload} disabled={reloadDisabled}>
                <RotateCcw aria-hidden="true" />{i18n.t("Reload")}</DropdownMenuItem>
              {onCopyPath ? (
                <DropdownMenuItem onClick={onCopyPath} disabled={!documentPath || reloadDisabled}>
                  <Copy aria-hidden="true" />{i18n.t("Copy path")}</DropdownMenuItem>
              ) : null}
          </TabFileMenu>
        ) : null}
      </div>
    </div>
  );
}

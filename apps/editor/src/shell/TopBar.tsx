import { ASSISTANT_SHORTCUT, COMMAND_CENTER_SHORTCUT } from "../shortcuts.ts";
import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useLayoutEffect, useRef, useState } from "react";
import { Maximize, MessageSquare, Minimize, Search } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { splitDocumentPath } from "./document-path.ts";
import type { AssistantButtonStatus } from "./AssistantPanel.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip.tsx";

export type DocumentView = "read" | "visual" | "source";

type TopBarProps = {
  onOpenCommandCenter?(): void;
  documentPath: string;
  /** Secondary search context; the tab row already names the active document. */
  location?: string[];
  fullscreen: boolean;
  fullscreenDisabled: boolean;
  onFullscreen(): void;
  onAssistant?(): void;
  assistantOpen?: boolean;
  /** Shown only in tab full screen, where the Activity bar and its Assistant item are hidden. */
  assistantStatus?: AssistantButtonStatus;
};

/** The name of the conversations' combined status, shared by the Activity bar Assistant item and the full-screen title-strip button. */
export function assistantStatusLabel(status: AssistantButtonStatus): string | undefined {
  return status ? i18n.t(status === "working" ? "Working…" : status === "completed" ? "Completed (unread)" : "Needs your attention") : undefined;
}

/** Shared title-strip search. Document actions belong to the owning tab row. */
export function TopBar({ onOpenCommandCenter, documentPath, location = [], fullscreen, fullscreenDisabled, onFullscreen, onAssistant, assistantOpen, assistantStatus: conversationsStatus }: TopBarProps) {
  useTranslation();
  const { name } = splitDocumentPath(documentPath);
  // The status has one place: the Activity bar item, or this button while full screen hides the bar.
  const assistantStatus = fullscreen ? conversationsStatus : undefined;
  const statusLabel = assistantStatusLabel(assistantStatus);
  const assistantLabel = statusLabel ? `${i18n.t("Assistant")} — ${statusLabel}` : i18n.t("Assistant");
  const fullscreenLabel = i18n.t(fullscreen ? "Exit full screen" : "Full screen");
  const commandButton = useRef<HTMLButtonElement>(null);
  const commandName = useRef<HTMLSpanElement>(null);
  const commandShortcut = useRef<HTMLElement>(null);
  const [commandDetail, setCommandDetail] = useState<"path" | "shortcut" | "name">("path");
  useLayoutEffect(() => {
    const button = commandButton.current;
    if (!button) return;
    let active = true;
    const header = button.parentElement!;
    const titlebar = header.closest<HTMLElement>(".app-titlebar") ?? header;
    const shell = header.closest<HTMLElement>(".app-shell");
    const actions = header.querySelector(".title-actions");
    // Resolve the adjustable CSS length through layout (including rem and root-font changes).
    const labelBreakpoint = document.createElement("span");
    labelBreakpoint.setAttribute("aria-hidden", "true");
    labelBreakpoint.style.cssText = "position:fixed;left:calc(-1 * var(--layout-assistant-label-breakpoint));top:0;visibility:hidden;pointer-events:none;height:0;width:calc(var(--layout-assistant-label-breakpoint) + var(--layout-activity-bar-width))";
    header.append(labelBreakpoint);
    const measure = () => {
      if (!active) return;
      if (shell) {
        const width = titlebar.clientWidth - parseFloat(getComputedStyle(titlebar).paddingRight);
        shell.dataset.assistantCompact = String(width < labelBreakpoint.getBoundingClientRect().width);
      }
      const style = getComputedStyle(button);
      const gap = parseFloat(style.columnGap);
      const available = button.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const action = commandName.current?.scrollWidth ?? 0;
      const shortcut = commandShortcut.current?.scrollWidth ?? 0;
      const icon = button.querySelector("svg")?.getBoundingClientRect().width ?? 0;
      header.style.setProperty("--title-actions-width", `${actions?.getBoundingClientRect().width ?? 0}px`);
      const withShortcut = icon + action + shortcut + gap * 2;
      // The secondary location yields first, then the shortcut; the action ellipsizes last.
      setCommandDetail(available >= withShortcut + 70 ? "path" : available >= withShortcut ? "shortcut" : "name");
    };
    const observer = new ResizeObserver(measure);
    observer.observe(button);
    observer.observe(header);
    observer.observe(labelBreakpoint);
    if (actions) observer.observe(actions);
    measure();
    void document.fonts.ready.then(measure);
    return () => { active = false; observer.disconnect(); labelBreakpoint.remove(); };
  }, [documentPath, name, location.join("/"), i18n.resolvedLanguage, Boolean(onAssistant)]);
  return (
    <header className="top-bar">
      <Button ref={commandButton} type="button" variant="outline" className="command-center-trigger" data-detail={commandDetail}
        aria-label={i18n.t("Find documents and commands")} title={i18n.t("Find documents and commands ({{shortcut}})", { shortcut: COMMAND_CENTER_SHORTCUT.label })}
        aria-haspopup="dialog" aria-keyshortcuts={COMMAND_CENTER_SHORTCUT.aria} onClick={onOpenCommandCenter}
        onMouseDown={event => { if (event.button === 0) event.preventDefault(); }}>
        <Search aria-hidden="true" />
        <span ref={commandName} className="command-center-action">{i18n.t("Find documents and commands")}</span>
        <span className="document-path" title={documentPath || undefined} aria-hidden="true">
          {documentPath ? location.map((folder, index) => (
            <span className="document-path-folder" key={index}>{folder}<span className="document-path-separator" aria-hidden="true">/</span></span>
          )) : null}
          <span className={documentPath ? "document-path-name" : undefined} data-testid="current-file" title={documentPath || undefined}>
            {documentPath ? name : i18n.t("No file opened")}
          </span>
        </span>
        <kbd ref={commandShortcut} aria-hidden="true">{COMMAND_CENTER_SHORTCUT.label}</kbd>
      </Button>
      <div className="title-actions">
        <Tooltip>
          <TooltipTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={fullscreenLabel}
            aria-pressed={fullscreen} aria-keyshortcuts="F11" disabled={fullscreenDisabled} onClick={onFullscreen} />}>
            {fullscreen ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
          </TooltipTrigger>
          <TooltipContent side="bottom">{fullscreenLabel} (F11)</TooltipContent>
        </Tooltip>
        {onAssistant ? <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="sm" className="assistant-trigger" aria-label={assistantLabel}
            aria-expanded={assistantOpen} aria-keyshortcuts={ASSISTANT_SHORTCUT.aria} data-status={assistantStatus} />}
            onMouseDown={event => { if (event.button === 0) event.preventDefault(); }} onClick={onAssistant}>
            <MessageSquare aria-hidden="true" />
            <span className="assistant-trigger-label">{i18n.t("Assistant")}</span>
            {assistantStatus ? <span className="assistant-status agent-dot" aria-hidden="true" /> : null}
          </TooltipTrigger>
          <TooltipContent>{assistantLabel} ({ASSISTANT_SHORTCUT.label})</TooltipContent>
        </Tooltip> : null}
      </div>
    </header>
  );
}

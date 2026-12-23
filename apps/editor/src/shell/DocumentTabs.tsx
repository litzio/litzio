import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { ArrowLeftToLine, ArrowLeftRight, ChevronDown, ExternalLink, PanelRightOpen, X } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.tsx";
import { tabLabels } from "../document-tabs.ts";
import { ContextMenu, type ContextMenuAction } from "@/components/ui/context-menu.tsx";

export function DocumentTabs({ tabs, allTabs = tabs, active, disabled, onActivate, onClose, onCloseMany, actions, onOpenRight, onMove, openRightDisabled, moveDisabled, onDragTab, windowAction, saveAsAction, chatAction }: {
  actions?: ReactNode;
  /** `state` names what the icon slot shows, such as a conversation's state. */
  tabs: { id: string; path: string; dirty: boolean; icon?: ReactNode; title?: string; state?: string }[];
  allTabs?: { id: string; path: string; title?: string }[];
  active: string | null;
  disabled: boolean;
  onActivate(id: string): void;
  onCloseMany?(ids: string[]): void;
  onClose(id: string): void;
  onOpenRight?(id: string): void;
  onMove?(id: string): void;
  windowAction?(id: string): { returning: boolean; disabled: boolean; disabledReason?: string; run(): void } | undefined;
  saveAsAction?(id: string): ContextMenuAction | undefined;
  chatAction?(id: string): ContextMenuAction | undefined;
  onDragTab?(event: DragEvent, id: string): void;
  openRightDisabled?: boolean;
  moveDisabled?: boolean;
}) {
  useTranslation();
  const row = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const labels = allTabs.map(tab => {
    if (tab.title) return { name: tab.title };
    const peers = allTabs;
    return tabLabels(peers)[peers.indexOf(tab)]!;
  });
  const names = labels.map(({ name, folder }) => folder ? `${name} — ${folder}` : name);
  const revealTab = (id: string | null) => {
    const list = row.current;
    const item = list && [...list.querySelectorAll<HTMLElement>('.document-tab')].find(item => item.dataset.tabId === id);
    if (!list || !item) return;
    // Fractional control widths need fractional geometry; offsetWidth rounds and clips close targets.
    const bounds = list.getBoundingClientRect(), rect = item.getBoundingClientRect();
    if (rect.left < bounds.left) list.scrollLeft -= Math.ceil(bounds.left - rect.left);
    else if (rect.right > bounds.right) list.scrollLeft += Math.ceil(rect.right - bounds.right);
  };
  const tabOrder = JSON.stringify(tabs.map(tab => tab.id));
  useLayoutEffect(() => {
    const list = row.current;
    if (!list) return;
    const reveal = () => revealTab(active);
    let width = list.getBoundingClientRect().width;
    let activeVisible = false;
    let measuredScroll = list.scrollLeft;
    const measure = () => {
      if (!list.clientWidth) return;
      const bounds = list.getBoundingClientRect();
      const ids = [...list.querySelectorAll<HTMLElement>('.document-tab')].filter(item => {
        const rect = item.getBoundingClientRect();
        return rect.left < bounds.left - 1 || rect.right > bounds.right + 1;
      }).map(item => item.dataset.tabId!);
      activeVisible = active !== null && !ids.includes(active);
      measuredScroll = list.scrollLeft;
      setHidden(previous => JSON.stringify(previous) === JSON.stringify(ids) ? previous : ids);
    };
    const observer = new ResizeObserver(() => {
      const nextWidth = list.getBoundingClientRect().width;
      // A label resize may keep a visible tab in view, but must not undo a pending scroll.
      if (nextWidth !== width || (activeVisible && list.scrollLeft === measuredScroll)) reveal();
      width = nextWidth;
      measure();
    });
    observer.observe(list);
    for (const item of list.children) observer.observe(item);
    list.addEventListener("scroll", measure);
    reveal();
    measure();
    return () => { observer.disconnect(); list.removeEventListener("scroll", measure); };
  }, [active, tabOrder]);
  return (
    <div className="document-tab-row">
      <div ref={row} className="document-tabs" role="tablist" aria-label={i18n.t("Documents")}>
        {tabs.map((tab, index) => {
          const labelIndex = allTabs.findIndex(item => item.id === tab.id);
          const tabRow = <div className="document-tab" key={tab.id} data-tab-id={tab.id} data-selected={tab.id === active} title={`${tab.path}`} role="presentation">
            <button type="button" role="tab" id={`tab-${tab.id}`} aria-controls={`panel-${tab.id}`}
              title={tab.title}
              aria-selected={tab.id === active} aria-disabled={disabled} tabIndex={tab.id === active ? 0 : -1}
              aria-label={`${names[labelIndex]}${tab.state ? `, ${tab.state}` : ""}${tab.dirty ? `, ${i18n.t("Unsaved changes")}` : ""}`}
              draggable={!disabled && Boolean(onDragTab)}
              onDragStart={event => onDragTab?.(event, tab.id)}
              onClick={() => { if (!disabled) onActivate(tab.id); }}
              onKeyDown={event => {
                if (disabled) return;
                const next = event.key === "ArrowRight" ? (index + 1) % tabs.length
                  : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
                  : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : null;
                if (next !== null) {
                  event.preventDefault();
                  onActivate(tabs[next]!.id);
                  event.currentTarget.ownerDocument.getElementById(`tab-${tabs[next]!.id}`)?.focus({ preventScroll: true });
                } else if (event.key === "Delete") {
                  event.preventDefault();
                  onClose(tab.id);
                }
              }}>
              {tab.icon}
              {/* The filename gives way first, so the folder that tells equal names apart stays visible. */}
              <span className="document-tab-name">
                <span className="document-tab-file">{labels[labelIndex]!.name}</span>

                {labels[labelIndex]!.folder ? <span className="document-tab-folder">{labels[labelIndex]!.folder}</span> : null}
              </span>
              <span className="document-tab-dirty" aria-hidden="true">{tab.dirty ? "•" : ""}</span>
            </button>
            <button type="button" className="document-tab-close" aria-label={i18n.t("Close {{name}}", { name: names[labelIndex] })}
              disabled={disabled} onClick={() => onClose(tab.id)}><X aria-hidden="true" /></button>
          </div>;
          const changeWindow = windowAction?.(tab.id);
          const saveAs = saveAsAction?.(tab.id);
          const chat = chatAction?.(tab.id);
          return onOpenRight || onMove || changeWindow || saveAs || chat ? <ContextMenu key={tab.id} trigger={tabRow} disabled={disabled} actions={[
            ...(saveAs ? [saveAs] : []),
            ...(onOpenRight ? [{ id: "open-right", group: "open", label: i18n.t("Open to the right"), icon: <PanelRightOpen aria-hidden="true" />, disabled: openRightDisabled, run: () => onOpenRight(tab.id) }] : []),
            ...(onMove ? [{ id: "move-group", group: "open", label: i18n.t("Move to other group"), icon: <ArrowLeftRight aria-hidden="true" />, disabled: moveDisabled, run: () => onMove(tab.id) }] : []),
            ...(changeWindow ? [{ id: "change-window", group: "open",
              label: i18n.t(changeWindow.returning ? "Return to main window" : "Move to new window"),
              icon: changeWindow.returning ? <ArrowLeftToLine aria-hidden="true" /> : <ExternalLink aria-hidden="true" />,
              disabled: changeWindow.disabled, disabledReason: changeWindow.disabledReason, disabledReasonSide: "right" as const,
              run: changeWindow.run }] : []),
            ...(chat ? [chat] : []),
            { id: "close", group: "close", label: i18n.t("Close"), icon: <X />, run: () => onClose(tab.id) },
            ...([
              ["Close Others", tabs.filter(other => other.id !== tab.id)],
              ["Close to the Left", tabs.slice(0, index)],
              ["Close to the Right", tabs.slice(index + 1)],
            ] as const).map(([label, targets]) => ({
              id: label, group: "close", label: i18n.t(label), icon: <X />, disabled: !targets.length || !onCloseMany,
              run: () => onCloseMany?.(targets.map(target => target.id)),
            })),
          ]} /> : tabRow;
        })}
      </div>
      {hidden.length > 0 ? <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="document-tabs-overflow" disabled={disabled}
          aria-label={i18n.t("Hidden tabs: {{count}}", { count: hidden.length })}
          title={i18n.t("Hidden tabs: {{count}}", { count: hidden.length })} />}>
          <ChevronDown className="size-3" aria-hidden="true" /><span>{hidden.length}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {tabs.filter(tab => hidden.includes(tab.id)).map(tab => {
            const index = allTabs.findIndex(item => item.id === tab.id);
            return <DropdownMenuItem key={tab.id} title={`${tab.path}`} onClick={() => { onActivate(tab.id); revealTab(tab.id); }}>
              <span className="document-tabs-menu-name">{names[index]}{tab.dirty ? " •" : ""}</span>
            </DropdownMenuItem>;
          })}
        </DropdownMenuContent>
      </DropdownMenu> : null}
      {actions}
    </div>
  );
}

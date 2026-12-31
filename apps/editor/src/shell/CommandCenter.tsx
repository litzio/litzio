import { Fragment, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Combobox } from "@base-ui/react/combobox";
import { Clock, Globe, Search, Star } from "lucide-react";
import { webAddress, withoutCredentials } from "../../shared/web-tab.ts";
import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { webRows } from "./web-library.ts";
import { recentCommands, rememberCommand, type WebLibrary } from "../preferences.ts";
import { Input } from "@/components/ui/input.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.tsx";
import { commandCenterResults, type CommandCenterItem } from "./command-center.ts";
import { conversationStateLabel, StateMark } from "./AssistantHistory.tsx";

export type CommandCenterMode = "all" | "assistant";

type Props = {
  fullscreen: boolean;
  mode: CommandCenterMode | null;
  items: CommandCenterItem[];
  openWeb?(address?: string): void;
  library?: WebLibrary;
  webDisabled?: boolean;
  returnFocus: RefObject<HTMLElement | null>;
  onClose(): void;
};

export function CommandCenter({ fullscreen, mode, items, returnFocus, onClose, openWeb, library, webDisabled }: Props) {
  useTranslation();
  const open = mode !== null;
  const [search, setSearch] = useState({ mode: "all" as CommandCenterMode, open: false, query: "" });
  const searchMode = mode ?? search.mode;
  const assistantOnly = searchMode === "assistant";
  if (open !== search.open || searchMode !== search.mode) setSearch({ mode: searchMode, open, query: "" });
  const query = search.query;
  const input = useRef<HTMLInputElement>(null);
  const previousMode = useRef(mode);
  const selected = useRef<CommandCenterItem | null>(null);
  const transfersFocus = useRef(false);
  useLayoutEffect(() => {
    if (open) transfersFocus.current = false;
  }, [open]);
  useLayoutEffect(() => {
    // The dialog stays open across mode changes. Focus the new combobox input after replacing the old one.
    if (mode && previousMode.current && mode !== previousMode.current) input.current?.focus({ preventScroll: true });
    previousMode.current = mode;
  }, [mode]);
  const recent = useMemo(() => mode === "all" ? recentCommands() : [], [mode]);
  const filtered = useMemo(() => {
    if (!open) return { groups: [], total: 0 };
    const options = { assistantOnly, fullscreen, recent };
    if (!openWeb || assistantOnly) return commandCenterResults(items, query, options);
    const address = webAddress(query);
    const command: CommandCenterItem = { id: "open-web", kind: "command", label: i18n.t("Open web page"),
      keywords: ["브라우저", "주소", "인터넷", "web", "url", "browser"], icon: Globe,
      disabled: webDisabled, takesFocus: true, run: () => openWeb() };
    const pages: CommandCenterItem[] = [];
    const opened = items.filter(item => item.kind === "web" && item.webUrl);
    const existing = opened.find(item => address.kind === "url" && item.webUrl === address.url);
    if (library && query.trim() && !query.trimStart().startsWith(">")) {
      const { favorites, recent } = webRows(library);
      const tabs = new Map(opened.map(item => [item.webUrl, item]));
      for (const group of [favorites, recent]) for (const entry of group) {
        if (address.kind === "url" && entry.url === address.url) continue;
        const tab = tabs.get(entry.url);
        pages.push(tab ? { ...tab, keywords: [entry.title, entry.url] }
          : { disabled: webDisabled, takesFocus: true, id: "page:" + entry.url, kind: "web", label: entry.title,
              detail: entry.url, icon: group === favorites ? Star : Clock, run: () => openWeb(entry.url) });
      }
    }
    if (address.kind === "url") {
      const web: CommandCenterItem = { ...command, kind: "web", detail: address.url, run: () => openWeb(address.url) };
      return commandCenterResults(items, query, { ...options, address: existing ?? web, pages });
    }
    return commandCenterResults([...items, command], query, { ...options, pages });
  }, [items, query, open, assistantOnly, fullscreen, recent, openWeb, library, webDisabled]);
  // The combobox tracks highlight by index. Keep the displayed conversation order during a search
  // while refreshing each row's content. Re-rank for the next query or opening.
  const previousOrder = useRef<{ mode: typeof mode; query: string; ids: string[] }>(undefined);
  const groups = useMemo(() => {
    const previous = previousOrder.current;
    const ranks = new Map(previous?.mode === mode && previous?.query === query ? previous.ids.map((id, index) => [id, index]) : []);
    return filtered.groups.map(group => group.kind !== "conversation" ? group : {
      ...group, items: [...group.items].sort((a, b) => (ranks.get(a.id) ?? ranks.size) - (ranks.get(b.id) ?? ranks.size)),
    });
  }, [filtered, mode, query]);
  useLayoutEffect(() => {
    previousOrder.current = { mode, query, ids: groups.find(group => group.kind === "conversation")?.items.map(item => item.id) ?? [] };
  }, [groups, mode, query]);
  const visible = useMemo(() => groups.flatMap(group => group.items), [groups]);
  const indexById = useMemo(() => new Map(visible.map((item, index) => [item.id, index])), [visible]);
  const close = (next: boolean) => { if (!next) onClose(); };
  const choose = (item: CommandCenterItem | null | undefined) => {
    if (!item || item.disabled) return;
    selected.current = item;
    transfersFocus.current = Boolean(item.takesFocus);
    // Activate the retained tab in the same commit as dismissal; Dialog owns final focus.
    if (item.openTab) item.run();
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={close} onOpenChangeComplete={next => {
      if (next) return;
      const item = selected.current;
      selected.current = null;
      // Release focus/inertness before commands or file admission open another dialog.
      if (item?.kind === "command") rememberCommand(item.id);
      if (item && !item.openTab) item.run();
    }}>
      <DialogContent className="command-center-dialog" showCloseButton={false} initialFocus={input}
        finalFocus={() => transfersFocus.current ? false : returnFocus.current ?? true}>
        <DialogTitle className="sr-only">{i18n.t(assistantOnly ? "Switch Assistant" : "Command center")}</DialogTitle>
        <DialogDescription className="sr-only">{i18n.t(assistantOnly
          ? "Choose an Assistant conversation to open."
          : "Search open tabs, documents in loaded folder lists, conversations and commands. Type > for commands only.")}</DialogDescription>
        <Combobox.Root<CommandCenterItem> key={searchMode} inline open={open} onOpenChange={close} autoHighlight
          items={visible} filteredItems={visible} value={null} inputValue={query}
          onInputValueChange={(value, details) => {
            // Rewriting the input's text would break the composition; its end reports the value once more.
            const composing = "isComposing" in details.event && details.event.isComposing;
            const next = openWeb && !assistantOnly && !composing ? withoutCredentials(value) : value;
            // Accepting an unchanged query leaves Base UI a pending highlight reset that undoes the next arrow key.
            if (next === query) return details.cancel();
            setSearch({ mode: searchMode, open, query: next });
          }} itemToStringLabel={item => item.label}
          isItemEqualToValue={(a, b) => a.id === b.id}
          onValueChange={choose}>
          <div className="command-center-search">
            <Search aria-hidden="true" size={16} />
            <Combobox.Input ref={input} autoFocus aria-label={i18n.t(assistantOnly ? "Search conversations" : "Search documents and commands")}
              placeholder={i18n.t(assistantOnly ? "Search conversations" : openWeb
                ? "Search open tabs, loaded documents and commands, or open a web address" : "Search open tabs, loaded documents and commands")}
              title={assistantOnly ? undefined : i18n.t("Type > for commands")}
              // Base UI withholds the value until a composition ends. Search the text shown while composing.
              onCompositionStart={event => event.preventBaseUIHandler()}
              onKeyDown={event => {
                if (!assistantOnly || event.key !== "Enter" || event.nativeEvent.isComposing ||
                    event.currentTarget.hasAttribute("aria-activedescendant") || !visible.length) return;
                event.preventDefault();
                choose(visible[0]);
              }}
              render={<Input />} />
            <kbd aria-hidden="true">Esc</kbd>
          </div>
          <Combobox.Empty className="command-center-empty">
            <p>{i18n.t(assistantOnly ? query.trim() ? "No matching conversations" : "No conversations yet." : "No matches")}</p>
            {!assistantOnly && <p>{i18n.t("Documents come from open tabs and loaded folder lists. Expand unread subfolders to include their documents; refresh folders to update loaded lists.")}</p>}
          </Combobox.Empty>
          <Combobox.List className="command-center-results">
            {groups.map(({ kind, label, items }, groupIndex) => (
              <Fragment key={kind}>
                {groupIndex > 0 && <Combobox.Separator className="command-center-group-separator" />}
                <Combobox.Group>
                  <Combobox.GroupLabel className="type-group-title command-center-group-label">{i18n.t(label)}</Combobox.GroupLabel>
                  {items.map(item => {
                    const description = item.kind === "conversation"
                      ? item.state && (item.state !== "failed" || !item.detail)
                        ? [conversationStateLabel(item.state), item.detail].filter(Boolean).join(" · ")
                        : item.detail
                      : (item.kind === "file" || item.kind === "document") && items.some(other => other !== item && other.label === item.label)
                        ? item.detail : undefined;
                    return <Combobox.Item key={item.id} value={item} index={indexById.get(item.id)} disabled={item.disabled} aria-keyshortcuts={item.ariaShortcut}
                      className="command-center-result" aria-label={item.label} aria-description={description}>
                      {item.kind === "conversation" ? <span className="command-center-conversation-mark"><StateMark state={item.state} /></span>
                        : <item.icon aria-hidden="true" size={16} />}
                      <span className="command-center-result-copy">
                        <span className="command-center-result-label">{item.label}</span>
                        {item.detail ? <span className="command-center-result-detail" title={item.detail}>{item.detail}</span> : null}
                      </span>
                      {item.shortcut ? <kbd>{item.shortcut}</kbd> : null}
                    </Combobox.Item>;
                  })}
                </Combobox.Group>
              </Fragment>
            ))}
          </Combobox.List>
          <Combobox.Status className="command-center-footer" data-testid="command-center-count">
            {!assistantOnly && !query.trim() ? i18n.t("Type a name to find open documents and documents in your folders.")
              : filtered.total > visible.length
              ? i18n.t("Showing {{shown}} of {{total}} results. Type more to narrow your search.", { shown: visible.length, total: filtered.total })
              : i18n.t("Results: {{total}}", { total: filtered.total })}
          </Combobox.Status>
          <div className="command-center-footer">
            <kbd title={i18n.t("Navigate")}>↑↓</kbd><kbd title={i18n.t(assistantOnly ? "Open" : "Run")}>Enter</kbd>
          </div>
        </Combobox.Root>
      </DialogContent>
    </Dialog>
  );
}

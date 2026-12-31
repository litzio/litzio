import { PanelScroll } from "./components/ui/scrollbar.tsx";
import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { InPlaceStatus } from "./ui/primitives.tsx";
import { Button } from "./components/ui/button.tsx";
import { ContextMenu, type ContextMenuAction } from "./components/ui/context-menu.tsx";
import { Input } from "./components/ui/input.tsx";
import { Status } from "./components/ui/status.tsx";
import { PanelHeader } from "./components/ui/panel-header.tsx";
import { PluginScreenIcon } from "./PluginIcon.tsx";
import { useHostClient } from "./host-context.tsx";
import { i18n } from "./i18n.ts";
import type { Plugin } from "./plugin-state.ts";
import type { Entry, Source } from "./plugin-source-registry.ts";
import type { PluginDestination, Target } from "./PluginAbout.tsx";

export type Item = PluginDestination & {
  description?: string; extensions?: string[]; installed?: Plugin; entry?: Entry; source?: Source; target?: Target;
};
export type Group = { id: string; name: string; items: Item[]; loading?: boolean; problem?: string; retry?(): void };
export function sourceTitle(source: Source) {
  return source.official ? i18n.t("Official source") : source.name ?? source.path;
}
export const itemKey = (item: PluginDestination) => JSON.stringify([item.sourceId, item.id]);

export function PluginBrowser({ groups, current, viewing, request, official, query, filter, open, actions, status, menu, batch, progress }: {
  groups: Group[]; current?: Item; viewing: boolean; request?: { official: boolean }; official?: string;
  query: string; filter(value: string): void; open(item: Item, follow: boolean): void;
  actions(item: Item): ContextMenuAction[]; status(item: Item): ReactNode;
  menu: ReactNode; batch: ReactNode; progress: ReactNode;
}) {
  const client = useHostClient();
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [cursor, move] = useState<string>();
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const headers = useRef(new Map<string, HTMLDivElement>());
  const visible = groups.flatMap(group => collapsed.has(group.id) ? [] : group.items);
  const stop = visible.find(item => itemKey(item) === cursor) ?? visible.find(item => item === current) ?? visible[0];
  const active = current && itemKey(current);
  const reveal = (key: string) => rows.current.get(key)?.scrollIntoView({ block: "nearest" });
  useLayoutEffect(() => {
    if (!current || !active) { move(undefined); return; }
    move(active);
    const id = current.sourceId ?? "installed";
    if (collapsed.has(id)) setCollapsed(previous => { const next = new Set(previous); next.delete(id); return next; });
    requestAnimationFrame(() => reveal(active));
  }, [active]);
  useLayoutEffect(() => {
    if (!list.current) return;
    const observer = new ResizeObserver(() => {
      if (list.current?.clientHeight && active) reveal(active);
    });
    observer.observe(list.current);
    return () => observer.disconnect();
  }, [active]);
  const jump = (id: string) => {
    const header = headers.current.get(id);
    if (header?.previousElementSibling && list.current) {
      const marker = header.previousElementSibling as HTMLElement;
      list.current.scrollTop = marker.offsetTop - parseFloat(getComputedStyle(header).top);
    }
  };
  useLayoutEffect(() => {
    if (!request) return;
    filter("");
    search.current?.focus();
    if (request.official && official) {
      setCollapsed(previous => { const next = new Set(previous); next.delete(official); return next; });
      requestAnimationFrame(() => jump(official));
    }
  }, [request, request?.official && official]);
  const navigate = (event: KeyboardEvent, row?: Item) => {
    if (event.nativeEvent.isComposing || !stop) return;
    if (!row && event.key === "Enter") { event.preventDefault(); open(stop, false); return; }
    if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const index = visible.indexOf(row ?? stop);
    const item = !row && !cursor ? (event.key === "ArrowDown" ? visible[0] : visible.at(-1))
      : visible[index + (event.key === "ArrowDown" ? 1 : -1)];
    if (!item) return;
    const key = itemKey(item);
    move(key);
    if (viewing) open(item, true);
    if (row) rows.current.get(key)?.focus({ preventScroll: true });
    reveal(key);
  };
  return <section className="plugin-list" aria-label={i18n.t("Plugins")}>
    <PanelHeader title={i18n.t("Plugins")} actions={menu} />
    <div className="plugin-search">
      <Search aria-hidden="true" />
      <Input ref={search} type="search" aria-label={i18n.t("Find plugins")} placeholder={i18n.t("Name, description, extension")}
        value={query} onChange={event => { filter(event.target.value); move(undefined); }} onKeyDown={event => navigate(event)} />
    </div>
    {progress}
    <PanelScroll viewport={<div ref={list} className="plugin-items" style={{ "--groups": groups.length } as CSSProperties} />}>
      {!groups.length && <p>{i18n.t("No plugins match the filter")}</p>}
      {groups.map(({ id, name, items, loading, problem, retry }, index) => {
        const folded = collapsed.has(id);
        const installed = id === "installed";
        return <Fragment key={id}>
          <div aria-hidden="true" />
          <div ref={node => { if (node) headers.current.set(id, node); else headers.current.delete(id); }}
            className="plugin-group" style={{ "--index": index } as CSSProperties}>
            <Button size="sm" variant="ghost" aria-expanded={!folded} title={name} onClick={event => {
              const header = event.currentTarget.parentElement!;
              if (Math.abs(header.offsetTop - (header.previousElementSibling as HTMLElement).offsetTop) > 1) { jump(id); return; }
              const next = new Set(collapsed);
              if (folded) next.delete(id); else next.add(id);
              setCollapsed(next);
            }}>{folded ? <ChevronRight /> : <ChevronDown />}<span className="type-item-name">{name}</span>
              {!loading && !problem && <span className="type-helper">{installed ? items.length : i18n.t("{{count}} available", { count: items.length })}</span>}
            </Button>
            {installed && !query && batch}
          </div>
          {!folded && (problem || loading ? <InPlaceStatus className="h-[5lh] overflow-auto" tone={problem ? "error" : "info"}>
            {problem ? <>{problem} <Button size="sm" variant="outline" onClick={retry}>{i18n.t("Retry")}</Button></>
              : <Status variant="plain" tone="progress" label={i18n.t("Loading")} />}
          </InPlaceStatus>
            : !items.length ? <p className="type-helper">{i18n.t(installed ? "No plugins installed" : "All installed.")}</p>
            : items.map(item => {
              const key = itemKey(item);
              const plugin = item.installed;
              return <section key={key} className="plugin-item" aria-label={item.name} data-current={stop === item && (!!cursor || !!current)} data-off={plugin && !plugin.enabled}>
                <ContextMenu actions={actions(item)} trigger={<Button variant="ghost" className="plugin-pick" aria-label={item.name}
                  ref={node => { if (node) rows.current.set(key, node); else rows.current.delete(key); }}
                  aria-current={current === item} title={[item.name, item.description].filter(Boolean).join("\n")}
                  tabIndex={stop === item ? 0 : -1} onKeyDown={event => navigate(event, item)}
                  onClick={() => { move(key); open(item, false); }}>
                  <PluginScreenIcon client={client} screen={{ plugin: item.id, icon: plugin?.iconName ?? item.entry?.icon ?? "LayoutDashboard", iconDigest: plugin?.iconDigest }} />
                  <span className="type-body">{item.name}</span>
                  <span className="type-helper">{item.description}</span>
                  <span className="plugin-tag">{status(item)}</span>
                </Button>} />
              </section>;
            }))}
        </Fragment>;
      })}
    </PanelScroll>
  </section>;
}

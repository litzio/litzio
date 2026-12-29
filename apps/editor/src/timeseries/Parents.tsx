import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { Check, ChevronDown, ChevronRight, Square, SquareCheck, SquareMinus } from "lucide-react";
import { Button } from "../components/ui/button.tsx";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { PanelScroll } from "../components/ui/scrollbar.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";
import { childTitle } from "./names.ts";

// Keep each parent at its first occurrence, with unparented groups in file or sort order.
export function sections<T extends { parent?: string }>(groups: T[]) {
  const result: { parent?: string; items: T[] }[] = [];
  const parents = new Map<string, T[]>();
  for (const group of groups) {
    const parent = group.parent;
    const items = parent && parents.get(parent);
    if (items) items.push(group);
    else {
      const section = { parent, items: [group] };
      if (parent) parents.set(parent, section.items);
      result.push(section);
    }
  }
  return result;
}

export function GroupBranch({ label, parent, count, open: expanded, search, toggle, children }: {
  label: string; parent?: string; count?: number; search: string; open: boolean; toggle(): void; children: ReactNode;
}) {
  const [foldedSearch, fold] = useState("");
  const open = search ? foldedSearch !== search : expanded;
  const Arrow = open ? ChevronDown : ChevronRight;
  return <>
    <Tooltip>
      <TooltipTrigger render={<Button size="sm" variant="ghost" className="series-branch w-full justify-start gap-1 px-0 ring-inset"
        aria-label={label} aria-expanded={open} onClick={search ? () => fold(open ? search : "") : toggle} />}>
        <Arrow /><span className={count ? "type-item-name truncate" : "truncate"}>{childTitle(label, parent)}</span>
        {count && <span className="type-helper ml-auto">{count}</span>}
      </TooltipTrigger>
      <TooltipContent className="[overflow-wrap:anywhere]">{label}</TooltipContent>
    </Tooltip>
    {open && <div className="pl-4">{children}</div>}
  </>;
}

export function ParentToggles({ parents, off, change }: {
  parents: string[]; off: ReadonlySet<string>; change(off: ReadonlySet<string>): void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  // Measure the same row even while the popover trigger takes its place.
  useLayoutEffect(() => {
    const node = track.current!;
    const row = node.firstElementChild!;
    const observer = new ResizeObserver(() => setCompact(row.scrollWidth > node.clientWidth));
    observer.observe(node);
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  const count = parents.length - off.size;
  const all = !off.size;
  const Icon = all ? SquareCheck : count ? SquareMinus : Square;
  const label = i18n.t("Parent groups · this tab only");
  const action = i18n.t(all ? "Turn all off" : "Turn all on");
  const summary = i18n.t("Parent groups {{on}} / {{total}}", { on: count, total: parents.length });
  const selectAll = <Tooltip>
    <TooltipTrigger render={<Button size="sm" variant="outline" className="gap-1 px-1 ring-inset"
      aria-pressed={all ? true : count ? "mixed" : false} aria-description={action}
      onClick={() => change(new Set(all ? parents : []))} />}>
      <Icon aria-hidden="true" />{i18n.t("All")}
    </TooltipTrigger>
    <TooltipContent side={compact ? "right" : "top"}>{action}</TooltipContent>
  </Tooltip>;
  function toggle(name: string) {
    const next = new Set(off);
    if (!next.delete(name)) next.add(name);
    change(next);
  }
  const choices = (stacked: boolean) => parents.map(name =>
    <Button key={name} size="sm" variant="outline" aria-pressed={!off.has(name)} onClick={() => toggle(name)}
      className={stacked ? "h-auto min-h-[var(--size-control-compact)] justify-start whitespace-normal py-1 text-left ring-inset" :
        "min-w-max flex-1 px-0 ring-inset"}>
      {stacked && <Check aria-hidden="true" className={off.has(name) ? "invisible" : ""} />}
      <span className="[overflow-wrap:anywhere]">{name}</span>
    </Button>);
  return <div ref={track} role="group" aria-label={label} className="relative shrink-0 overflow-hidden">
    <div inert={compact} className={"series-parent-toggles flex w-max min-w-full gap-1" + (compact ? " invisible absolute" : "")}>
      {selectAll}{choices(false)}
    </div>
    {compact && <Popover>
      <BasePopover.Trigger render={<Button size="sm" variant="outline" aria-label={summary} className="w-full gap-1 px-1 ring-inset" />}>
        <span className="truncate">{i18n.t("Parent groups")}</span>{count} / {parents.length}<ChevronDown />
      </BasePopover.Trigger>
      <PopoverContent align="start" className="series-picker" aria-label={label}>
        <span className="type-item-name">{label}</span>
        {selectAll}
        <PanelScroll viewport={<div className="series-groups" />}>
          <div className="grid gap-1">{choices(true)}</div>
        </PanelScroll>
      </PopoverContent>
    </Popover>}
  </div>;
}

export function ParentCheck({ name, total, shown, set, children, searching }: {
  name: string; total: number; shown: number; set(value: boolean): void; children: ReactNode; searching: boolean;
}) {
  const [expanded, expand] = useState(false);
  const open = searching || expanded;
  const Arrow = open ? ChevronDown : ChevronRight;
  return <>
    <div className="flex items-center gap-1">
      <Button size="icon-sm" variant="ghost" className="ring-inset" aria-expanded={open}
        aria-label={i18n.t("Expand or collapse {{name}}", { name })} disabled={searching} onClick={() => expand(!expanded)}>
        <Arrow />
      </Button>
      <label className="min-w-0 flex-1">
        <input type="checkbox" aria-label={name} checked={shown === total}
          ref={el => { if (el) el.indeterminate = shown > 0 && shown < total; }}
          onChange={event => set(event.target.checked)} />
        <span className="type-item-name min-w-0 flex-1 truncate" title={name}>{name}</span>
        <span className="type-helper">{shown} / {total}</span>
      </label>
    </div>
    {open && <div className="pl-12">{children}</div>}
  </>;
}

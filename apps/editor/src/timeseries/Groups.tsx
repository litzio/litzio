import { PanelScroll } from "../components/ui/scrollbar.tsx";
import { useLayoutEffect, useState, type RefObject } from "react";
import { EyeOff, ListFilter } from "lucide-react";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";
import type { Info, Source } from "./api.ts";
import { useSignalPreference } from "./SignalPanel.tsx";
import { trackSignalList, type GroupId } from "./shown-groups.ts";
import { ParentCheck, sections } from "./Parents.tsx";
import { childTitle } from "./names.ts";

type Group = { parent?: string; id: GroupId; label: string; names: string[] };
type Choice = Omit<Group, "names"> & { count: number };

export function groupId({ name }: { name?: string }, index: number): GroupId {
  return name ?? index + 1;
}

function parseHidden(saved: string): GroupId[] {
  try {
    const value: unknown = JSON.parse(saved);
    if (Array.isArray(value) && value.every(id => typeof id === "string" || typeof id === "number")) return value;
  } catch { /* Show every group. */ }
  return [];
}

export function parentOff({ parent }: { parent?: string }, off: ReadonlySet<string>) {
  return !!parent && off.has(parent);
}

export function useHiddenGroups(groups: Info["groups"], off: ReadonlySet<string>, source?: Source) {
  const [saved, remember] = useSignalPreference(source && "groups." + JSON.stringify([source.reader, source.definition ?? source.path]));
  const hidden: ReadonlySet<GroupId> = new Set(source ? parseHidden(saved) : []);
  // The assistant reads the list as it is on screen when a message is sent.
  useLayoutEffect(() => {
    if (!source) return;
    const ids = groups.map(groupId);
    if (!off.size) return trackSignalList({ client: source.client, path: source.path, ids, hidden });
    // The assistant can address a repeated name only as a whole. Keep it if any copy is visible.
    const visible = new Set(ids.filter((id, i) => !hidden.has(id) && !parentOff(groups[i], off)));
    return trackSignalList({ client: source.client, path: source.path, ids, hidden: new Set(ids.filter(id => !visible.has(id))) });
  });
  // Saved groups that this file lacks stay hidden for the other logs.
  function show(ids: GroupId[], shown: boolean) {
    const next = new Set(hidden);
    for (const id of ids) shown ? next.delete(id) : next.add(id);
    remember(next.size ? JSON.stringify([...next]) : "");
  }
  return [hidden, show] as const;
}

// A hide button on every heading would slow down searches in files with hundreds of groups.
export function GroupHeading({ label, hide }: { label: string; hide?(): void }) {
  const [hovered, hover] = useState(false);
  const [focused, focus] = useState(false);
  return (
    <summary className="cursor-pointer truncate py-1 font-medium" title={label}
      // React misses pointerenter when hiding a group moves the next one under the pointer.
      onPointerOver={() => hover(true)} onPointerLeave={() => hover(false)}
      onFocus={() => focus(true)}
      onBlur={event => focus(event.currentTarget.contains(event.relatedTarget))}>
      {label}
      {hide && (hovered || focused) && <HideGroup label={label} hide={hide} />}
    </summary>
  );
}

function HideGroup({ label, hide }: { label: string; hide(): void }) {
  const action = i18n.t("Hide group {{name}}", { name: label });
  return (
    <Tooltip>
      <TooltipTrigger render={<Button size="icon-sm" variant="ghost" aria-label={action} title="" className="ring-inset"
        onClick={event => {
          // The heading would fold the group.
          event.preventDefault();
          hide();
        }} />}>
        <EyeOff />
      </TooltipTrigger>
      <TooltipContent className="[overflow-wrap:anywhere]">{action}</TooltipContent>
    </Tooltip>
  );
}

export function GroupPicker({ open, setOpen, trigger, groups, hidden, show, definition }: {
  open: boolean;
  setOpen(open: boolean): void;
  trigger: RefObject<HTMLButtonElement | null>;
  groups: Group[];
  hidden: ReadonlySet<GroupId>;
  show(ids: GroupId[], shown: boolean): void;
  definition: boolean;
}) {
  // Repeated names share one saved choice, even when displayed under different parents.
  const rows = new Map<string, Choice>();
  const ids = new Set<GroupId>();
  for (const { id, parent, label, names } of groups) {
    ids.add(id);
    const key = JSON.stringify([parent, id]);
    rows.set(key, { id, parent, label, count: (rows.get(key)?.count ?? 0) + names.length });
  }
  const count = [...ids].filter(id => hidden.has(id)).length;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <BasePopover.Trigger render={<Button ref={trigger} size="sm" variant="outline" className="self-start" />}>
        <ListFilter />{count ? i18n.t("Hidden groups ({{n}})", { n: count }) : i18n.t("Choose groups")}
      </BasePopover.Trigger>
      <PopoverContent align="start" className="series-picker" aria-label={i18n.t("Choose groups")} finalFocus={trigger}>
        <GroupChoices groups={[...rows.values()]} hidden={hidden} show={show} count={count} total={ids.size} definition={definition} />
      </PopoverContent>
    </Popover>
  );
}

function GroupChoices({ groups, hidden, show, count, total, definition }: {
  groups: Choice[];
  total: number;
  hidden: ReadonlySet<GroupId>;
  show(ids: GroupId[], shown: boolean): void;
  count: number;
  definition: boolean;
}) {
  const [filter, setFilter] = useState("");
  const words = filter.trim().toLowerCase().split(/\s+/);
  const found = groups.filter(({ label, parent }) => words.every(word => label.toLowerCase().includes(word) || parent?.toLowerCase().includes(word)));
  const ids = found.map(group => group.id);
  return (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <span className="type-item-name">{i18n.t("Choose groups")}</span>
        <span className="type-helper" role="status">{i18n.t("{{shown}} shown · {{hidden}} hidden", { shown: total - count, hidden: count })}</span>
      </div>
      <Input placeholder={i18n.t("Search groups")} aria-label={i18n.t("Search groups")} value={filter} onChange={event => setFilter(event.target.value)} />
      <div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={() => show(ids, true)}>{i18n.t("Turn all on")}</Button>
        <Button size="sm" variant="outline" onClick={() => show(ids, false)}>{i18n.t("Turn all off")}</Button>
      </div>
      <PanelScroll viewport={<div className="series-groups" />}>
        {!found.length && <span className="type-helper">{i18n.t("No matches")}</span>}
        {sections(found).map(({ parent, items }) => {
          const rows = items.map(({ id, label, count }) => (
            <label key={typeof id + id}>
              <input type="checkbox" aria-label={label} checked={!hidden.has(id)} onChange={event => show([id], event.target.checked)} />
              <span className="min-w-0 flex-1 truncate" title={label}>{typeof id === "string" ? childTitle(label, parent) : label}</span>
              <span className="type-helper">{count}</span>
            </label>
          ));
          if (!parent) return rows[0];
          const children = items.map(item => item.id);
          return <ParentCheck key={"parent:" + parent} name={parent} total={children.length}
            shown={children.filter(id => !hidden.has(id)).length} searching={!!filter.trim()}
            set={on => show(children, on)}>{rows}</ParentCheck>;
        })}
      </PanelScroll>
      <span className="type-helper">{i18n.t(definition ? "Applies to all logs using this definition file" : "Applies to this file")}</span>
    </>
  );
}

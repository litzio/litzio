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

type Group = { id: GroupId; label: string; names: string[] };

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

export function useHiddenGroups(groups: Info["groups"], source?: Source) {
  const [saved, remember] = useSignalPreference(source && "groups." + JSON.stringify([source.reader, source.definition ?? source.path]));
  const hidden: ReadonlySet<GroupId> = new Set(source ? parseHidden(saved) : []);
  // The assistant reads the list as it is on screen when a message is sent.
  useLayoutEffect(() => source && trackSignalList({ client: source.client, path: source.path, ids: groups.map(groupId), hidden }));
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
  // Groups with the same name are hidden together.
  const rows = new Map<GroupId, { id: GroupId; label: string; count: number }>();
  for (const { id, label, names } of groups) rows.set(id, { id, label, count: (rows.get(id)?.count ?? 0) + names.length });
  const all = [...rows.values()];
  const count = all.filter(group => hidden.has(group.id)).length;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <BasePopover.Trigger render={<Button ref={trigger} size="sm" variant="outline" className="self-start" />}>
        <ListFilter />{count ? i18n.t("Hidden groups ({{n}})", { n: count }) : i18n.t("Choose groups")}
      </BasePopover.Trigger>
      <PopoverContent align="start" className="series-picker" aria-label={i18n.t("Choose groups")} finalFocus={trigger}>
        <GroupChoices groups={all} hidden={hidden} show={show} count={count} definition={definition} />
      </PopoverContent>
    </Popover>
  );
}

function GroupChoices({ groups, hidden, show, count, definition }: {
  groups: { id: GroupId; label: string; count: number }[];
  hidden: ReadonlySet<GroupId>;
  show(ids: GroupId[], shown: boolean): void;
  count: number;
  definition: boolean;
}) {
  const [filter, setFilter] = useState("");
  const words = filter.trim().toLowerCase().split(/\s+/);
  const found = groups.filter(({ label }) => words.every(word => label.toLowerCase().includes(word)));
  const ids = found.map(group => group.id);
  return (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <span className="type-item-name">{i18n.t("Choose groups")}</span>
        <span className="type-helper" role="status">{i18n.t("{{shown}} shown · {{hidden}} hidden", { shown: groups.length - count, hidden: count })}</span>
      </div>
      <Input placeholder={i18n.t("Search groups")} aria-label={i18n.t("Search groups")} value={filter} onChange={event => setFilter(event.target.value)} />
      <div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={() => show(ids, true)}>{i18n.t("Turn all on")}</Button>
        <Button size="sm" variant="outline" onClick={() => show(ids, false)}>{i18n.t("Turn all off")}</Button>
      </div>
      <PanelScroll viewport={<div className="series-groups" />}>
        {!found.length && <span className="type-helper">{i18n.t("No matches")}</span>}
        {found.map(({ id, label, count }) => (
          <label key={typeof id + id}>
            <input type="checkbox" aria-label={label} checked={!hidden.has(id)} onChange={event => show([id], event.target.checked)} />
            <span className="min-w-0 flex-1 truncate" title={label}>{label}</span>
            <span className="type-helper">{count}</span>
          </label>
        ))}
      </PanelScroll>
      <span className="type-helper">{i18n.t(definition ? "Applies to all logs using this definition file" : "Applies to this file")}</span>
    </>
  );
}

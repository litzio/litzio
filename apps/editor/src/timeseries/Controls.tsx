import { FieldError } from "../ui/primitives.tsx";
import { GroupBranch, ParentToggles, sections } from "./Parents.tsx";
import { PanelScroll } from "../components/ui/scrollbar.tsx";
import { useSignalPreference } from "./SignalPanel.tsx";
import { GroupHeading, GroupPicker, groupId, parentOff, useHiddenGroups } from "./Groups.tsx";
import { useMemo, useRef, useState, useId } from "react";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { displayName, fullName, type Preset, type Source } from "./api.ts";
import { groupTitle } from "./names.ts";
import { NameText } from "./NameText.tsx";
import { dashes, palette } from "./draw.ts";
import { EyeOff, ArrowDownAZ, BetweenHorizontalStart, ListOrdered, Plus, X, Check, PanelBottomClose, PanelBottomOpen, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "../components/ui/dialog.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";
import { parseSI, type Range } from "./geometry.ts";

/** A short piece of the signal's line, in its color and style. */
export function LineSample({ token, dash }: { token: string; dash: number }) {
  return (
    <svg className="series-sample" viewBox="0 0 20 16" aria-hidden="true" style={{ color: "var(" + token + ")" }}>
      <path d="M0 8H20" stroke="currentColor" strokeWidth="2" strokeDasharray={dashes[dash].join(" ") || undefined} />
    </svg>
  );
}

export function SplitSignal({ name, run }: { name: string; run(): void }) {
  const label = i18n.t("Move {{name}} to a new graph below", { name });
  return (
    <Tooltip>
      <TooltipTrigger render={<Button size="icon-sm" variant="ghost" className="series-split" aria-label={label} onClick={run} />}>
        <BetweenHorizontalStart />
      </TooltipTrigger>
      <TooltipContent side="bottom">{i18n.t("Move to a new graph")}</TooltipContent>
    </Tooltip>
  );
}

export function SignalPicker({ label, open, children }: { label: string; open(): void; children: React.ReactNode }) {
  const trigger = useRef<HTMLButtonElement>(null);
  // Adding a signal moves the button. The open list stays where it is, under the pointer.
  const [rect, setRect] = useState<DOMRect>();
  return (
    <Popover onOpenChange={next => { if (next) setRect(trigger.current!.getBoundingClientRect()); }}>
      <BasePopover.Trigger ref={trigger} render={<Button size="icon-sm" variant="ghost" aria-label={label} onClick={open} />}>
        <Plus />
      </BasePopover.Trigger>
      <PopoverContent align="start" className="series-picker" aria-label={label}
        anchor={rect && { getBoundingClientRect: () => rect }}>
        <div className="type-item-name">{label}</div>
        {children}
      </PopoverContent>
    </Popover>
  );
}

export function SignalName({ name, label, token, change }: {
  /** The original name, with the display name if there is one. */
  name: string;
  label: string;
  token: string;
  change(value: string): void;
}) {
  const [editing, setEditing] = useState<number>();
  const restore = useRef(false);
  const action = i18n.t("Change display name for {{name}}", { name });
  if (editing) return (
    <Input compact autoFocus aria-label={action} defaultValue={label}
      className="px-2 ring-inset" style={{ width: Math.max(160, editing + 12) }}
      onFocus={event => event.currentTarget.select()}
      onBlur={() => setEditing(undefined)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
        event.preventDefault();
        event.stopPropagation();
        const { value, defaultValue } = event.currentTarget;
        // Confirming an untouched short name must not save it as a display name.
        if (event.key === "Enter" && value !== defaultValue) change(value.replace(/[\u0000-\u001f\u0085\u2028\u2029\uD800-\uDFFF]/gu, "").trim());
        restore.current = true;
        setEditing(undefined);
      }}
    />
  );
  return (
    <Button size="sm" variant="ghost" className="min-w-0 shrink px-1 ring-inset" aria-label={action}
      ref={button => {
        if (button && restore.current) {
          restore.current = false;
          button.focus();
        }
      }}
      title={name}
      style={{ color: "var(" + token + ")" }}
      onDoubleClick={event => setEditing(event.currentTarget.offsetWidth)}
      onKeyDown={event => {
        if (event.key !== "Enter" && event.key !== "F2") return;
        event.preventDefault();
        event.stopPropagation();
        setEditing(event.currentTarget.offsetWidth);
      }}>
      <NameText>{label}</NameText>
    </Button>
  );
}

export function SignalColor({ name, token, dash, automatic, choose }: {
  name: string;
  token: string;
  dash: number;
  automatic: boolean;
  choose(token?: string): void;
}) {
  const label = i18n.t("Signal color: {{name}}", { name });
  return (
    <Popover>
      <BasePopover.Trigger
        render={
          <Button size="icon-sm" variant="ghost" aria-label={label} style={{ color: "var(" + token + ")" }}>
            <LineSample token={token} dash={dash} />
          </Button>
        }
      />
      <PopoverContent compact align="start" aria-label={label}>
        <div className="flex items-center gap-1">
          {Object.entries(palette).map(([key, color]) => (
            <BasePopover.Close
              key={key}
              render={
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={i18n.t(color)}
                  aria-pressed={key === token}
                  onClick={() => choose(key)}
                >
                  <span className="series-swatch" style={{ backgroundColor: "var(" + key + ")" }}>
                    {key === token && <Check />}
                  </span>
                </Button>
              }
            />
          ))}
          <BasePopover.Close
            render={
              <Button size="sm" variant="ghost" aria-pressed={automatic} onClick={() => choose()}>
                {automatic && <Check />}
                {i18n.t("Automatic")}
              </Button>
            }
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function Fold({ side, open, toggle }: { side?: boolean; open: boolean; toggle(): void }) {
  const Icon = side ? (open ? PanelLeftClose : PanelLeftOpen) : open ? PanelBottomClose : PanelBottomOpen;
  const label = side
    ? i18n.t(open ? "Hide signals" : "Show signals")
    : i18n.t(open ? "Hide measurements" : "Show measurements");
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button size="icon-sm" variant="ghost" aria-label={label} aria-expanded={open} onClick={toggle} />}
      >
        <Icon aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export type AxisEdit = { graph?: number; bounds: Range };
export function AxisDialog({ edit, apply, close }: { edit: AxisEdit; apply(range?: Range): void; close(): void }) {
  const errorId = useId();
  const [error, setError] = useState(false);
  const horizontal = edit.graph === undefined;
  const labels = horizontal
    ? [i18n.t("Start time"), i18n.t("End time")]
    : [i18n.t("Minimum value"), i18n.t("Maximum value")];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent>
        <DialogTitle>
          {horizontal ? i18n.t("X range · all graphs") : i18n.t("Y range · graph {{n}}", { n: edit.graph! + 1 })}
        </DialogTitle>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const [a, b] = Array.from(event.currentTarget.querySelectorAll("input"), (input) => parseSI(input.value));
            if (
              !Number.isFinite(b - a) ||
              b <= a ||
              (horizontal && Math.max(Math.abs(a), Math.abs(b)) > Number.MAX_SAFE_INTEGER)
            )
              return setError(true);
            apply([a, b]);
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            {labels.map((label, i) => (
              <label className="grid gap-2" key={label}>
                {label}
                <Input autoFocus={!i} defaultValue={edit.bounds[i]} aria-invalid={error || undefined}
                  aria-describedby={error ? errorId : undefined} onChange={() => setError(false)} />
              </label>
            ))}
          </div>
          <FieldError passive side="top" id={errorId}>{error && i18n.t("Enter a valid range in increasing order.")}</FieldError>
          <DialogFooter>
            {!horizontal && (
              <Button type="button" variant="outline" className="mr-auto" onClick={() => apply()}>
                {i18n.t("Automatic")}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={close}>
              {i18n.t("Cancel")}
            </Button>
            <Button type="submit">{i18n.t("Apply")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Signals({
  source,
  groups,
  displayNames,
  shortNames,
  graph,
  graphs,
  colors,
  styles,
  foldable,
  toggle,
  drag,
}: {
  displayNames: Preset["displayNames"];
  shortNames: ReadonlyMap<string, string>;
  groups: import("./api.ts").Info["groups"];
  /** The graph whose signals this list chooses. */
  graph: number;
  graphs: { names: string[] }[];
  colors: Map<string, string>;
  styles: Map<string, number>;
  /** Set for the signal panel, which remembers how it is viewed. */
  source?: Source;
  foldable: { constants: ReadonlySet<string>; empty: ReadonlySet<string>; hasEmpty?: boolean };
  toggle(name: string): void;
  drag?(name?: string): void;
}) {
  const chosen = graphs[graph].names;
  const path = source?.path;
  const input = useRef<HTMLInputElement>(null);
  const parents = useMemo(() => source ? [...new Set(groups.flatMap(g => g.parent ? [g.parent] : []))] : [], [groups, source]);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const hideable = parents.length > 0 || (groups.length > 1 && groups.some(group => group.name));
  const [hidden, show] = useHiddenGroups(groups, off, hideable ? source : undefined);
  const picker = useRef<HTMLButtonElement>(null);
  const [picking, pick] = useState(false);
  const [filter, setFilter] = useSignalPreference(path && "search." + path);
  const [order, setOrder] = useSignalPreference(path && "order");
  const [empty, setEmpty] = useSignalPreference(path && "empty");
  const [hide, setHide] = useState(true);
  const [folds, setFolds] = useState<ReadonlyMap<string | number, boolean>>(new Map());
  const [seen, setSeen] = useState<{ graph: number; chosen?: string[] }>({ graph });
  if (seen.graph !== graph || seen.chosen !== chosen) {
    // Newly selected signals open their group. Switching graphs leaves groups the user folded.
    const added = new Set(!seen.chosen && parents.length ? graphs.flatMap(g => g.names) :
      chosen.filter(name => !seen.chosen?.includes(name)));
    const next = new Map(folds);
    groups.forEach(({ signals, parent }, index) => {
      if (!signals.some(signal => added.has(signal.name))) return;
      if (seen.graph === graph || !next.has(index)) next.set(index, true);
      if (parent && (seen.graph === graph || !next.has(parent))) next.set(parent, true);
    });
    setSeen({ graph, chosen });
    setFolds(next);
  }
  const unfolded = (index: string | number) => folds.get(index) ?? groups.length <= 10;
  const alphabetical = order === "name";
  const hideEmpty = !!path && empty !== "show";
  const search = filter.trim().toLowerCase();
  const words = search.split(/\s+/);
  const grouped = parents.length > 0 || groups.length > 1 || !!groups[0]?.name;
  const language = i18n.language;
  const ordered = useMemo(() => {
    const compare = new Intl.Collator(language, { numeric: true, sensitivity: "base" }).compare;
    const result = groups.map(({ name, signals, axis, parent }, index) => {
      const label = groupTitle({ name, axis }, index);
      const names = signals.map(signal => signal.name);
      if (alphabetical) names.sort(compare);
      return { id: groupId({ name }, index), index, label, names, parent: source ? parent : undefined };
    });
    if (alphabetical) result.sort((a, b) => compare(a.parent ?? a.label, b.parent ?? b.label) || compare(a.label, b.label));
    return result;
  }, [groups, alphabetical, language, source]);
  const found = ordered.map(group => {
    const label = group.label.toLowerCase();
    const parent = group.parent?.toLowerCase();
    const all = !search || (grouped && words.every(word => label.includes(word) || parent?.includes(word)));
    const names = group.names.filter(name => {
      if ((hide && foldable.constants.has(name)) || (hideEmpty && foldable.empty.has(name))) return false;
      if (all) return true;
      const original = name.toLowerCase();
      const alias = displayName(name, displayNames).toLowerCase();
      return words.every(word => original.includes(word) || alias.includes(word) || parent?.includes(word));
    });
    return { ...group, names };
  }).filter(g => g.names.length);
  const isHidden = (g: typeof ordered[number]) => hidden.has(g.id) || parentOff(g, off);
  const concealed = ordered.filter(isHidden);
  const visible = found.filter(g => !isHidden(g));
  const matches = visible.flatMap(g => g.names);
  const hiddenMatches = found.reduce((n, g) => n + g.names.length, 0) - matches.length;
  // A signal in a hidden group stays hidden when its checkbox below is cleared, so that count leaves it out.
  const remaining = (names: ReadonlySet<string>) =>
    concealed.reduce((n, g) => n - g.names.filter(name => names.has(name)).length, names.size);
  const constants = remaining(foldable.constants);
  const empties = remaining(foldable.empty);
  const sort = i18n.t(alphabetical ? "Restore file order" : "Sort by signal name");
  const clear = i18n.t("Clear signal search");
  const hiddenCount = i18n.t("In hidden groups: {{n}}", { n: hiddenMatches });
  // Reuse unchanged rows while narrowing a large list.
  const rows = useMemo(() => {
    const selected = new Set(chosen);
    const homes = new Map<string, number[]>();
    graphs.forEach(({ names }, i) => names.forEach(name => homes.set(name, [...homes.get(name) ?? [], i + 1])));
    const result = new Map<string, React.ReactNode>();
    for (const group of ordered) for (const name of group.names) {
      const short = shortNames.get(name)!;
      const label = displayName(name, displayNames, short);
      const full = fullName(name, displayNames);
      const elsewhere = selected.has(name) ? undefined : homes.get(name);
      const places = elsewhere && i18n.t("In graph {{list}}", { list: elsewhere.join(", ") });
      result.set(name, (
        <label key={name} title={full} draggable={!!drag}
          onDragStart={e => {
            e.dataTransfer.setData("text/plain", name);
            e.dataTransfer.effectAllowed = "copy";
            drag?.(name);
          }}
          onDragEnd={() => drag?.()}>
          <input type="checkbox" aria-label={full} aria-description={places} checked={selected.has(name)} onChange={() => toggle(name)} />
          <NameText>{label}</NameText>
          {label !== short && <NameText className="type-helper">{short}</NameText>}
          {homes.has(name) && <span className="series-place" title={places}>
            <LineSample token={colors.get(name)!} dash={styles.get(name)!} />
            {elsewhere && <span className="type-helper" aria-hidden="true">G{elsewhere[0]}</span>}
          </span>}
        </label>
      ));
    }
    return result;
  }, [ordered, chosen, graphs, colors, styles, displayNames, shortNames, toggle, drag]);
  const row = (name: string) => rows.get(name);
  const allOff = off.size > 0 && off.size === parents.length && !matches.length &&
    !ordered.some(g => !g.parent && hidden.has(g.id));
  const hiddenEmpty = parents.length > 0 && !matches.length && (concealed.length === groups.length || hiddenMatches > 0);
  const branch = (key: string | number) => ({
    open: unfolded(key),
    toggle: () => setFolds(previous => new Map(previous).set(key, !unfolded(key))),
  });
  return (
    <>
      <div className="flex items-center gap-1">
        <div className="relative min-w-0 flex-1">
          <Input
            ref={input}
            className={path && filter ? "pr-[calc(35%+2.25rem)]" : ""}
            placeholder={i18n.t("Search signals")}
            aria-label={i18n.t("Search signals")}
            value={filter}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              const first = matches.find((name) => !chosen.includes(name));
              if (first !== undefined) toggle(first);
            }}
            onChange={(e) => setFilter(e.target.value)}
          />
          {search && path && <span className="type-helper absolute right-9 top-1/2 max-w-[35%] -translate-y-1/2 truncate text-right leading-tight" role="status">
            {i18n.t("Found {{n}}", { n: matches.length })}
            {hiddenMatches > 0 && <span className="flex items-center justify-end gap-1" title={hiddenCount}>
              <span className="sr-only">{hiddenCount}</span>
              <EyeOff className="size-[1em]" aria-hidden="true" /><span aria-hidden="true">{hiddenMatches}</span>
            </span>}
          </span>}
          {path && filter && <Tooltip>
            <TooltipTrigger render={<Button size="icon-sm" variant="ghost" aria-label={clear}
              className="absolute right-1 top-1/2 -translate-y-1/2"
              onClick={() => { setFilter(""); input.current?.focus(); }} />}>
              <X />
            </TooltipTrigger>
            <TooltipContent>{clear}</TooltipContent>
          </Tooltip>}
        </div>
        {path && <Tooltip>
          <TooltipTrigger render={<Button size="icon-sm" variant="ghost" aria-label={sort}
            onClick={() => setOrder(alphabetical ? "" : "name")} />}>
            {alphabetical ? <ListOrdered /> : <ArrowDownAZ />}
          </TooltipTrigger>
          <TooltipContent>{sort}</TooltipContent>
        </Tooltip>}
      </div>
      <label className="series-constants">
        <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />
        {hide && constants ? i18n.t("Hidden constants ({{n}})", { n: constants }) : i18n.t("Hide constant signals")}
      </label>
      {path && foldable.hasEmpty && <label className="series-constants">
        <input type="checkbox" checked={hideEmpty} onChange={e => setEmpty(e.target.checked ? "" : "show")} />
        {hideEmpty && empties ? i18n.t("Hidden empty signals ({{n}})", { n: empties }) : i18n.t("Hide empty signals")}
      </label>}
      {source && hideable && <GroupPicker open={picking} setOpen={pick} trigger={picker} groups={ordered}
        hidden={hidden} show={show} definition={!!source.definition} />}
      {parents.length > 0 && <ParentToggles parents={parents} off={off} change={setOff} />}
      <PanelScroll key={grouped && search ? "search" : "all"} viewport={<div className="series-list" />}>
        {allOff ? <span role="status" className="type-helper break-keep">{i18n.t("Turn on a parent group to see signals.")}</span>
        : hiddenEmpty ? <div className="grid justify-items-start gap-2">
          <span role="status" className="type-helper break-keep">{i18n.t("Hidden groups leave no visible signals.")}</span>
          <Tooltip>
            <TooltipTrigger render={<Button size="sm" variant="outline" onClick={() => {
              show(ordered.map(g => g.id), true);
              setOff(new Set());
              input.current?.focus();
            }} />}>{i18n.t("Show all groups")}</TooltipTrigger>
            <TooltipContent>{i18n.t(source?.definition ? "Show these groups in all logs using this definition" : "Show all groups")}</TooltipContent>
          </Tooltip>
        </div> : !matches.length && (!search && concealed.length === groups.length ? <div className="grid justify-items-start gap-2">
          <span className="type-helper">{i18n.t("All groups are hidden.")}</span>
          <Button size="sm" variant="outline" onClick={() => pick(true)}>{i18n.t("Choose groups")}</Button>
        </div> : <span className="type-helper">{i18n.t("No matches")}</span>)}
        {!grouped ? matches.map(row) : parents.length ? sections(visible).map(({ parent, items }) => {
          const leaves = items.map(({ id, index, label, names }) =>
            <GroupBranch key={index} label={label} parent={typeof id === "string" ? parent : undefined} search={search} {...branch(index)}>
              {names.map(row)}
            </GroupBranch>);
          return parent ? <GroupBranch key={"parent:" + parent} label={parent} count={items.length} search={search}
            {...branch(parent)}>{leaves}</GroupBranch> : leaves[0];
        }) : visible.map(({ id, index, label, names }) =>
          <details key={index} open={!!search || unfolded(index)}
            onToggle={event => {
              const { open } = event.currentTarget;
              // Folding search results is temporary.
              if (!search && open !== unfolded(index)) setFolds(previous => new Map(previous).set(index, open));
            }}>
            <GroupHeading label={label} hide={source && hideable ? () => {
              show([id], false);
              picker.current?.focus();
            } : undefined} />
            {names.map(row)}
          </details>)}
      </PanelScroll>
    </>
  );
}

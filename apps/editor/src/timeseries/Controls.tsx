import { useRef, useState } from "react";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { displayName, type Preset } from "./api.ts";
import { palette } from "./draw.ts";
import { Check, PanelBottomClose, PanelBottomOpen, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "../components/ui/dialog.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";
import { parseSI, type Range } from "./geometry.ts";

export function SignalName({ name, label, token, change }: {
  name: string;
  label: string;
  token: string;
  change(value: string): void;
}) {
  const [editing, setEditing] = useState(false);
  const restore = useRef(false);
  const action = i18n.t("Change display name for {{name}}", { name: label });
  if (editing) return (
    <Input compact autoFocus aria-label={action} defaultValue={label}
      className="w-40 shrink-0 px-2 ring-inset"
      onFocus={event => event.currentTarget.select()}
      onBlur={() => setEditing(false)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Enter") change(event.currentTarget.value.replace(/[\u0000-\u001f\u0085\u2028\u2029\uD800-\uDFFF]/gu, "").trim());
        restore.current = true;
        setEditing(false);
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
      title={name === label ? name : label + " · " + name}
      style={{ color: "var(" + token + ")" }}
      onDoubleClick={() => setEditing(true)}
      onKeyDown={event => {
        if (event.key !== "Enter" && event.key !== "F2") return;
        event.preventDefault();
        event.stopPropagation();
        setEditing(true);
      }}>
      <span>{label}</span>
    </Button>
  );
}

export function SignalColor({ name, token, automatic, choose }: {
  name: string;
  token: string;
  automatic: boolean;
  choose(token?: string): void;
}) {
  const label = i18n.t("Signal color: {{name}}", { name });
  return (
    <Popover>
      <BasePopover.Trigger
        render={
          <Button size="icon-sm" variant="ghost" aria-label={label} style={{ color: "var(" + token + ")" }}>
            <span className="series-swatch" />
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
                <Input autoFocus={!i} defaultValue={edit.bounds[i]} />
              </label>
            ))}
          </div>
          {error && (
            <div role="alert" className="text-destructive">
              {i18n.t("Enter a valid range in increasing order.")}
            </div>
          )}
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
  groups,
  displayNames,
  chosen,
  foldable,
  toggle,
  drag,
}: {
  displayNames: Preset["displayNames"];
  groups: import("./api.ts").Info["groups"];
  chosen: string[];
  foldable: ReadonlySet<string>;
  toggle(name: string): void;
  drag?(name?: string): void;
}) {
  const [filter, setFilter] = useState("");
  const [hide, setHide] = useState(true);
  const search = filter.trim().toLowerCase();
  const grouped = groups.length > 1 || !!groups[0]?.name;
  const visible = groups.map(({ name, signals, axis }, index) => {
    const label = name ?? (i18n.t("Group {{n}}", { n: index + 1 }) + (axis.name ? " · " + axis.name : ""));
    const all = grouped && label.toLowerCase().includes(search);
    return { index, label, names: signals.map(s => s.name).filter(name =>
      (!hide || !foldable.has(name)) && (all || name.toLowerCase().includes(search) || displayName(name, displayNames).toLowerCase().includes(search))) };
  }).filter(g => g.names.length);
  const matches = visible.flatMap(g => g.names);
  const row = (name: string) => (
    <label
      key={name}
      draggable={!!drag}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", name);
        e.dataTransfer.effectAllowed = "copy";
        drag?.(name);
      }}
      onDragEnd={() => drag?.()}
    >
      <input type="checkbox" checked={chosen.includes(name)} onChange={() => toggle(name)} />
      <span title={name}>{name}</span>
      {displayName(name, displayNames) !== name &&
        <span className="type-helper" title={displayName(name, displayNames)}>{displayName(name, displayNames)}</span>}
    </label>
  );
  return (
    <>
      <Input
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
      <label className="series-constants">
        <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />
        {hide && foldable.size ? i18n.t("Hidden constants ({{n}})", { n: foldable.size }) : i18n.t("Hide constant signals")}
      </label>
      <div className="series-list" key={grouped && search ? "search" : "all"}>
        {!matches.length && <span className="type-helper">{i18n.t("No matches")}</span>}
        {!grouped ? matches.map(row) : visible.map(({ index, label, names }) =>
          <details key={index} open={!!search || groups.length <= 10 || names.some(name => chosen.includes(name))}>
            <summary className="cursor-pointer truncate py-1 font-medium" title={label}>{label}</summary>
            {names.map(row)}
          </details>)}
      </div>
    </>
  );
}

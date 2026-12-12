import { useState } from "react";
import { PanelBottomClose, PanelBottomOpen, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "../components/ui/dialog.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";
import type { Range } from "./geometry.ts";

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
            const [a, b] = Array.from(event.currentTarget.querySelectorAll("input"), (input) => input.valueAsNumber);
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
                <Input autoFocus={!i} type="number" step="any" defaultValue={edit.bounds[i]} />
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
  names,
  chosen,
  foldable,
  toggle,
  drag,
}: {
  names: string[];
  chosen: string[];
  foldable: ReadonlySet<string>;
  toggle(name: string): void;
  drag?(name?: string): void;
}) {
  const [filter, setFilter] = useState("");
  const [hide, setHide] = useState(true);
  const search = filter.trim().toLowerCase();
  const matches = names.filter(
    (name) => (!hide || !foldable.has(name)) && name.toLowerCase().includes(search),
  );
  return (
    <>
      <Input
        placeholder={i18n.t("Search signals")}
        aria-label={i18n.t("Search signals")}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <label className="series-constants">
        <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />
        {hide && foldable.size ? i18n.t("Hidden constants ({{n}})", { n: foldable.size }) : i18n.t("Hide constant signals")}
      </label>
      <div className="series-list">
        {!matches.length && <span className="type-helper">{i18n.t("No matches")}</span>}
        {matches.map((name) => (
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
          </label>
        ))}
      </div>
    </>
  );
}

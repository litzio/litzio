import { useId, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "../components/ui/dialog.tsx";
import { DropdownMenuItem, DropdownMenuSeparator } from "../components/ui/dropdown-menu.tsx";
import { FieldError } from "../ui/primitives.tsx";
import { i18n } from "../i18n.ts";
import { defaultSize, presets, validDimension } from "./graph-image.ts";

export function ImageSizeMenu({ size, choose, custom }: {
  size: string; choose(value: string): void; custom(): void;
}) {
  const current = size === "screen" || presets.includes(size) ? size : "custom";
  return (
    <>
      <DropdownMenuSeparator />
      <div className="type-control px-3 py-1 text-muted-foreground">{i18n.t("Image size")}</div>
      {[...presets, "custom", "screen"].map(value => (
        <DropdownMenuItem key={value} role="menuitemradio" aria-checked={current === value}
          onClick={() => value === "custom" ? custom() : choose(value)}>
          <Check className={current === value ? "" : "invisible"} aria-hidden />
          {value === "screen" ? i18n.t("Match screen") : value === "custom"
            ? i18n.t("Custom size") + (current === value ? " · " + size : "") : value}
        </DropdownMenuItem>
      ))}
    </>
  );
}

export function ImageSizeDialog({ size, apply, close }: {
  size: string; apply(value: string): void; close(): void;
}) {
  const id = useId();
  const [values, setValues] = useState((size === "screen" ? defaultSize : size).split("×"));
  const fields = [
    { label: i18n.t("Width (px)"), min: 640, max: 3840 },
    { label: i18n.t("Height (px)"), min: 360, max: 2160 },
  ];
  const invalid = fields.map(({ min, max }, i) =>
    !/^\d+$/.test(values[i]) || !validDimension(Number(values[i]), min, max));
  return (
    <Dialog open onOpenChange={open => { if (!open) close(); }}>
      <DialogContent className="max-w-sm">
        <DialogTitle>{i18n.t("Image size")}</DialogTitle>
        <form className="grid gap-4" onSubmit={event => {
          event.preventDefault();
          if (invalid.includes(true)) return;
          apply(values.map(Number).join("×"));
          close();
        }}>
          <div className="grid grid-cols-2 gap-3">
            {fields.map(({ label, min, max }, i) => (
              <div key={label} className="grid gap-2">
                <label htmlFor={id + i}>{label}</label>
                <Input id={id + i} inputMode="numeric" autoFocus={!i} value={values[i]}
                  aria-invalid={invalid[i]} aria-describedby={invalid[i] ? id + "error" + i : undefined}
                  onChange={event => setValues(values.map((v, j) => j === i ? event.target.value : v))} />
                <FieldError id={id + "error" + i}>
                  {invalid[i] && i18n.t("Enter an integer from {{min}} to {{max}}.", { min, max })}
                </FieldError>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>{i18n.t("Cancel")}</Button>
            <Button type="submit" disabled={invalid.includes(true)}>{i18n.t("Apply")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

import { format } from "./draw.ts";
import { NameText } from "./NameText.tsx";

// The distinct units in a column. The widest one sizes every slot so digits line up across signals.
export function unitSlot(names: string[], units: Map<string, string>) {
  return [...new Set(names.flatMap(name => units.get(name) ?? []))].join("\n");
}

export type ValueNames = Map<string, Map<number, string>>;

// Keep the same space for all rows, even when the pointer moves to an unnamed value.
export function valueNameSlot(names: string[], labels: ValueNames) {
  if (!names.some(name => labels.has(name))) return;
  return (name: string, value?: number) => value === undefined ? "" : labels.get(name)?.get(value) ?? "";
}

export function Value({ value, unit, slot, valueName }: {
  value?: number | string | null; unit?: string; slot: string; valueName?: string;
}) {
  return <>
    {format(value)}
    {slot && <>{" "}<span className="series-unit" data-units={slot}>{typeof value === "number" && Number.isFinite(value) && unit}</span></>}
    {valueName !== undefined && (
      <span className="series-value-name" title={valueName || undefined}>
        {valueName && <> · <NameText>{valueName}</NameText></>}
      </span>
    )}
  </>;
}

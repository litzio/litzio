import { format } from "./draw.ts";

// The distinct units in a column. The widest one sizes every slot so digits line up across signals.
export function unitSlot(names: string[], units: Map<string, string>) {
  return [...new Set(names.flatMap(name => units.get(name) ?? []))].join("\n");
}

export function Value({ value, unit, slot }: { value?: number | string | null; unit?: string; slot: string }) {
  if (!slot) return format(value);
  return <>
    {format(value)}{" "}
    <span className="series-unit" data-units={slot}>{typeof value === "number" && Number.isFinite(value) && unit}</span>
  </>;
}

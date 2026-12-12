import { z } from "zod";

export type TimeseriesPreset = z.infer<typeof timeseriesPresetSchema>;

const column = z.string().refine(value => !!value.trim());
export const timeseriesPresetSchema = z.strictObject({
  timeColumn: column.optional(),
  graphs: z.array(z.strictObject({
    signals: z.array(column).min(1),
    y: z.tuple([z.number(), z.number()]).refine(([low, high]) => low < high).optional(),
  })).min(1),
  collapsed: z.array(z.enum(["signals", "table"])).refine(items => new Set(items).size === items.length).optional(),
});

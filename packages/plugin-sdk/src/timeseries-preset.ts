import { z } from "zod";

export type TimeseriesPreset = z.infer<typeof timeseriesPresetSchema>;

const column = z.string().refine(value => !!value.trim());
export const timeseriesPresetSchema = z.strictObject({
  csv: z.strictObject({
    headerRow: z.int().positive(),
    delimiter: z.enum([",", "\t", ";"]),
    axis: z.literal("row").optional(),
  }).optional(),
  timeColumn: column.optional(),
  graphs: z.array(z.strictObject({
    signals: z.array(column).min(1),
    y: z.tuple([z.number(), z.number()]).refine(([low, high]) => low < high).optional(),
  })).min(1),
  displayNames: z.record(column, z.string().refine(value =>
    !!value && value === value.trim() && !/[\u0000-\u001f\u0085\u2028\u2029\uD800-\uDFFF]/u.test(value))).optional(),
  colors: z.record(column, z.enum(["blue", "red", "green", "violet", "amber", "plum", "teal"])).optional(),
  collapsed: z.array(z.enum(["signals", "table"])).refine(items => new Set(items).size === items.length).optional(),
}).refine(value => !value.csv?.axis || value.timeColumn === undefined);

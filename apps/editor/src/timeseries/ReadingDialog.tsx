import { FieldError } from "../ui/primitives.tsx";
import { useEffect, useState, useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "../components/ui/dialog.tsx";
import { Input } from "../components/ui/input.tsx";
import { SelectControl } from "../components/ui/settings.tsx";
import {
  displayName, info, listPresets, matchingLayout, readings, QueryError, type Candidate, type Info, type Preset,
  type Preview, type Reading, type SavedReading, type Source,
} from "./api.ts";
import { problem } from "./useSeries.ts";

type Props = {
  source: Source;
  preview: Preview;
  current?: Info;
  message: string;
  close(): void;
  open(next: Info, reading: Reading, preset?: Preset): void;
};

export function ReadingDialog({ source, preview, current, message, close, open }: Props) {
  const { t } = useTranslation();
  const options = preview.candidates;
  const find = ({ csv }: Reading) => options.find(c => c.headerRow === csv?.headerRow && c.delimiter === csv.delimiter);
  const [candidate, select] = useState(find(source) ?? options[0]);
  const [axis, setAxis] = useState(current?.csv?.axis ? "row" : current?.timeColumn ? ":" + current.timeColumn : "");
  const [filter, search] = useState("");
  const [saved, setSaved] = useState<SavedReading[]>([]);
  const [selected, choose] = useState<SavedReading>();
  const [pending, setPending] = useState(false);
  const errorId = useId();
  const [error, setError] = useState(message);
  const [confirm, setConfirm] = useState<Candidate>();
  const { headerRow, delimiter, names, timeColumns } = candidate;
  const rows = [...new Set(options.map(c => c.headerRow))].sort((a, b) => a - b);
  const separators = options.filter(c => c.headerRow === headerRow);
  const labels = { ",": t("Comma"), "\t": t("Tab"), ";": t("Semicolon") };
  const times = timeColumns.filter(name => name.toLowerCase().includes(filter.toLowerCase()));

  useEffect(() => {
    const controller = new AbortController();
    readings(source, controller.signal).then(({ readings }) => {
      if (!controller.signal.aborted) setSaved(readings);
    }).catch(() => {
      if (!controller.signal.aborted) setError(t("Preset operation failed."));
    });
    return () => controller.abort();
  }, [source]);

  function change(next: typeof candidate, value = "", preset?: SavedReading) {
    select(next);
    choose(preset);
    setAxis(value);
    search("");
    setError("");
    setConfirm(undefined);
  }

  async function apply() {
    setPending(true);
    setError("");
    try {
      const reading: Reading = selected ?? {
        csv: { headerRow, delimiter, ...(axis === "row" && { axis: "row" }) },
        timeColumn: axis.startsWith(":") ? axis.slice(1) : undefined,
      };
      const target = { ...source, csv: reading.csv, timeColumn: reading.timeColumn };
      const next = await info(target);
      if (!selected) return open(next, reading);
      const list = await listPresets(target, undefined, selected.name);
      if (list.receipt.revision !== next.receipt.revision) throw new QueryError("changed", "changed");
      const match = list.candidates[0];
      if (!match || match.preset.timeColumn !== reading.timeColumn ||
          JSON.stringify(match.preset.csv) !== JSON.stringify(reading.csv)) return setError(t("No matching presets"));
      if ((current || match.missing.length) && JSON.stringify(match) !== JSON.stringify(confirm)) return setConfirm(match);
      open(next, reading, matchingLayout(match));
    } catch (e) {
      setError(problem(e));
    } finally {
      setPending(false);
    }
  }

  return <Dialog open onOpenChange={value => { if (!value && !pending) close(); }}>
    <DialogContent className="sm:max-w-[min(44rem,calc(100%-2rem))]">
      <DialogTitle>{t("Reading settings")}</DialogTitle>
      <form className="grid min-w-0 gap-4" onSubmit={e => { e.preventDefault(); if (!pending && axis) void apply(); }}>
        <div className="overflow-auto rounded-md border border-border max-h-[32vh]" tabIndex={0}>
          <table className="w-full whitespace-pre text-left font-mono text-sm">
            <tbody>{preview.preview.map(({ row, text }) =>
              <tr key={row} className={row === headerRow ? "bg-muted font-bold" : ""}>
                <th className="w-12 border-r border-border px-3 py-1 text-right text-muted-foreground">{row}</th>
                <td className="px-3">{text}</td>
              </tr>)}</tbody>
          </table>
        </div>
        <div className="truncate text-muted-foreground" title={names.join(" · ")}>{names.join(" · ")}</div>
        <fieldset disabled={pending} className="grid min-w-0 gap-3">
          {!!saved.length && <label className="grid grid-cols-[8rem_1fr] items-center">
            {t("Presets")}
            <SelectControl value={selected?.name ?? ""} options={[
              { value: "", label: t("Custom settings") },
              ...saved.map(s => ({ value: s.name, label: s.label ? s.label + " · " + s.pluginName : s.name })),
            ]} onValueChange={name => {
              const preset = saved.find(s => s.name === name);
              if (!preset) return change(candidate);
              const next = find(preset);
              if (!next || preset.timeColumn && !next.timeColumns.includes(preset.timeColumn)) {
                change(candidate);
                return setError(t("No matching presets"));
              }
              change(next, preset.csv.axis ? "row" : preset.timeColumn ? ":" + preset.timeColumn : "auto", preset);
            }} />
          </label>}
          <div className="grid grid-cols-[1fr_1.3fr_2fr] items-end gap-3">
            <label className="grid min-w-0 gap-2">{t("Header row")}
              <SelectControl value={headerRow} options={rows.map(n => ({ value: String(n), label: String(n) }))}
                onValueChange={value => change(options.find(c => c.headerRow === Number(value))!)} />
            </label>
            <label className="grid min-w-0 gap-2">{t("Delimiter")}
              <SelectControl value={delimiter} options={separators.map(c => ({ value: c.delimiter, label: labels[c.delimiter] }))}
                onValueChange={value => change(separators.find(c => c.delimiter === value)!)} />
            </label>
            <div className="grid min-w-0 gap-2">
              {timeColumns.length > 10 && <Input aria-label={t("Search columns")} placeholder={t("Search columns")}
                value={filter} onChange={e => { change(candidate); search(e.target.value); }} />}
              <label className="grid min-w-0 gap-2">{t("Horizontal axis")}
                <SelectControl value={axis} placeholder={t("Choose an axis")} onValueChange={value => change(candidate, value)}
                  options={[
                    ...(axis === "auto" ? [{ value: "auto", label: t("Automatic") }] : []),
                    ...times.map(name => ({ value: ":" + name, label: name })),
                    { value: "row", label: t("Row number") },
                  ]} />
              </label>
            </div>
          </div>
        </fieldset>
        {confirm && <div className="max-h-28 overflow-auto [overflow-wrap:anywhere]">
          {current ? t("Replace the current layout?") : t("Apply matching signals?")}
          {!!confirm.missing.length && <div>{t("Missing signals ({{n}})", { n: confirm.missing.length })} · <span title={confirm.missing.join(", ")}>{confirm.missing.map(name => displayName(name, confirm.preset.displayNames)).join(", ")}</span></div>}
        </div>}
        <FieldError passive side="top" align="end" id={errorId}>{error}</FieldError>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={close}>{t("Cancel")}</Button>
          <Button type="submit" aria-describedby={error ? errorId : undefined} disabled={pending || !axis}>{t("Apply")}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

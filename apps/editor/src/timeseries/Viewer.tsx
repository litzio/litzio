import { WithFieldError, InPlaceStatus } from "../ui/primitives.tsx";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { SelectControl } from "../components/ui/settings.tsx";
import { splitDocumentPath } from "../shell/document-path.ts";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { presetNames, memory, info, inspect, checkInput, type Info, type Preset, type Preview, type Reading, type Source } from "./api.ts";
import { problem, useProgress } from "./useSeries.ts";
import { manualColors } from "./draw.ts";
import { Charts } from "./Charts.tsx";
import { ReadingDialog } from "./ReadingDialog.tsx";
import "./viewer.css";

type Opened = { generation?: number; initial: Info; timeColumn?: string; preset?: Preset };

export default function Viewer({ client, path, initial, changeDefinition }: Source & { changeDefinition(): void; initial: Info | Preview }) {
  const { t } = useTranslation();
  const [current, setCurrent] = useState<Opened | undefined>("groups" in initial ? { initial, timeColumn: initial.reading?.timeColumn, preset: initial.preset } : undefined);
  const [preview, setPreview] = useState("preview" in initial ? initial : undefined);
  const [displayNames, setDisplayNames] = useState(() => presetNames(current?.preset));
  const [manual, setManual] = useState(() => current?.preset ? manualColors(current.preset) : new Map<string, string>());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [forgotten, forget] = useState(false);
  const opened = current?.initial;
  const source = useMemo(() => ({ client, path, reader: current?.initial.reader, definition: current?.initial.definition, csv: current?.initial.csv, timeColumn: current?.timeColumn }), [client, path, current]);

  function open(next: Info, reading: Reading, preset?: Preset) {
    if (current) checkInput(current.initial, next, path);
    if (preset) {
      setManual(manualColors(preset));
      setDisplayNames(presetNames(preset));
    }
    setCurrent({ generation: (current?.generation ?? 0) + 1, initial: next, timeColumn: reading.timeColumn, preset });
    setPreview(undefined);
    setError("");
  }

  async function run(action: () => Promise<void>) {
    setError("");
    setLoading(true);
    try { await action(); }
    catch (e) { setError(problem(e)); }
    finally { setLoading(false); }
  }

  async function showSettings(message = "") {
    const data = await inspect(source, true);
    if ("preview" in data) {
      setError(message);
      setPreview(data);
    }
  }

  const settings = (ready = false) => <>
    {opened?.reader ? <>
      <WithFieldError action side="bottom" error={error}><span className="max-w-48 truncate" title={opened.readerTitle}>{opened.readerTitle}</span></WithFieldError>
      {opened.definition && <Popover>
        <BasePopover.Trigger render={<Button size="sm" variant="outline" title={opened.definition} />}>
          <span className="max-w-60 truncate">{splitDocumentPath(opened.definition).name}</span>
        </BasePopover.Trigger>
        <PopoverContent className="grid gap-2">
          <span className="break-all">{opened.definition}</span>
          <BasePopover.Close render={<Button variant="outline" size="sm" onClick={changeDefinition} />}>{t("Change definition")}</BasePopover.Close>
          <Button variant="ghost" size="sm" disabled={!ready || forgotten || loading || !!opened.definitionWarning}
            onClick={() => run(async () => { await memory(source, "delete"); forget(true); })}>{t("Forget definition")}</Button>
        </PopoverContent>
      </Popover>}
      {opened.remembered && !forgotten && <span>{t("Remembered file")}</span>}
      {opened.definitionWarning && <span role="status">{t("Damaged record · Cannot remember definition")}</span>}
    </> : <WithFieldError action side="bottom" error={!preview && error}>
      <Button size="sm" variant="outline" disabled={loading} onClick={() => run(() => showSettings())}>{t("Reading settings")}</Button>
    </WithFieldError>}
  </>;
  return <>
    {current ? <Session key={current.generation ?? 0}
      current={current} source={source} settings={settings} loading={loading} manual={manual} setManual={setManual}
      displayNames={displayNames} setDisplayNames={setDisplayNames}
      change={name => run(async () => {
        const reading = { ...source, timeColumn: name };
        open(await info(reading), reading);
      })}
      correct={message => run(() => showSettings(message))}
      apply={async preset => {
        const csv = preset.csv ?? { headerRow: current.initial.csv!.headerRow, delimiter: current.initial.csv!.delimiter };
        const reading = { ...source, csv, timeColumn: preset.timeColumn };
        open(await info(reading), reading, preset);
      }}
    /> : settings()}
    {preview && <ReadingDialog source={source} preview={preview} current={current?.initial} message={error}
      close={() => { setPreview(undefined); setError(""); }} open={open} />}
  </>;
}

function Session({ current, source, settings, change, apply, ...props }: {
  current: Opened;
  source: Source;
  settings(ready?: boolean): React.ReactNode;
  loading: boolean;
  manual: Map<string, string>;
  setManual(colors: Map<string, string>): void;
  displayNames: Preset["displayNames"];
  setDisplayNames(names: Preset["displayNames"]): void;
  change(name: string): void;
  apply(preset: Preset): Promise<void>;
  correct(message: string): void;
}) {
  const { t } = useTranslation();
  const { snapshot, moved, error } = useProgress(source, current.initial);
  const { axis, signals } = snapshot.groups[0];
  if (error) return <>{settings()}<InPlaceStatus tone="error">{error}</InPlaceStatus></>;
  return <Charts {...props} loading={props.loading || moved} source={source} snapshot={snapshot} preset={current.preset} switchAxis={apply}
    header={<>
      {snapshot.reader ? null : snapshot.csv?.axis ? <span>{t("Row number")}</span> : <label>
        {t("Time axis")}
        <SelectControl compact disabled={props.loading || moved} value={axis.name} onValueChange={change}
          options={[axis, ...signals].map(({ name }) => ({ value: name, label: name }))} />
      </label>}
      {settings(snapshot.conversion.state === "ready")}
    </>}
  />;
}

import { useTranslation } from "react-i18next";
import { useId, useRef, useState } from "react";
import { screenUI as ui } from "../views/screen-ui.ts";

import { useScreenConfirmation } from "../views/screen-confirmation.tsx";
import { useHostClient } from "../host-context.tsx";

export function ScreenPartsExample({ state }: { state: string }) {
  const {t, i18n}=useTranslation();
  const ko = i18n.language.startsWith("ko");
  const [voltage, setVoltage] = useState(true);
  const [current, setCurrent] = useState(false);
  const lifetime = useRef(new AbortController());
  const {confirm, dialog} = useScreenConfirmation(useHostClient(), lifetime);
  const [selectedKey,setSelectedKey] = useState<string | number>();
  const [confirmation,setConfirmation] = useState("");
  const [range, setRange] = useState([0, 4]);
  const [menuResult,setMenuResult] = useState("Ready");
  const [kind, setKind] = useState<"line" | "bar">("line");
  const rows = [10, 18, 12, 24, 16].map((value, time) => ({ time, value })).slice(range[0], range[1] + 1);
  return <ui.ScreenLayout title="Screen parts" actions={<ui.Toolbar label="Header actions"><ui.Select hideLabel label="Header chart" value={kind} options={[{value:"line",label:"Line"},{value:"bar",label:"Bar"}]} onValueChange={value=>setKind(value as "line" | "bar")} /><ui.Button onClick={()=>setKind(kind === "line" ? "bar" : "line")}>Switch header chart</ui.Button></ui.Toolbar>}>
    <MeasurementPreview values={rows.map(row => row.value)} />
    <ui.Toolbar label="Measurements tools"><ui.Select label="Chart kind" value={kind} options={[{value:"line",label:"Line"},{value:"bar",label:"Bar"}]} onValueChange={value=>setKind(value as "line" | "bar")} disabled={state === "disabled"}/><ui.Button variant="destructive" onClick={()=>confirm({title:"Clear measurements?",message:"This removes the loaded measurements.",confirmLabel:"Clear"}).then(value=>setConfirmation(String(value))).catch(error=>setConfirmation(error.name))}>Clear measurements</ui.Button><details hidden={!confirmation}><summary>{t("Details")}</summary><output aria-label="Confirmation result">{confirmation}</output></details><ui.Button disabled={state === "disabled"} onClick={() => setKind(kind === "line" ? "bar" : "line")}>Switch chart</ui.Button></ui.Toolbar><ui.Toolbar><ui.SummaryCard label="Count" value={rows.length} description="Loaded measurements" /><ui.SummaryCard label="Total" value={rows.reduce((sum, row) => sum + row.value, 0)} /></ui.Toolbar>
    <ui.Section title={t("Dataset")}><ui.Row kind="fact" label={t("Records")}>{rows.length}</ui.Row><ui.Row kind="fact" label={t("Selection")}>{selectedKey ?? t("None")}</ui.Row><ui.Row label={t("Connection")}><ui.Status variant="plain" tone="ok" label={t("Connected")} /></ui.Row></ui.Section>
    <ui.Toolbar label="Target actions"><ui.Select hideLabel label="Target measurement" placeholder="Choose measurement" value={selectedKey === undefined ? "" : String(selectedKey)} options={rows.map(row=>({value:String(row.time),label:`Measurement ${row.time+1}`}))} onValueChange={value=>setSelectedKey(Number(value))} />
      <ui.ContextMenu trigger={<ui.Button>{ko ? "측정 대상" : "Measurement target"}</ui.Button>} actions={[
        {id:"inspect",label:ko ? "측정값 보기" : "Inspect measurement",icon:null,run:()=>setMenuResult("Inspected")},
        {id:"record",label:ko ? "기록" : "Record",icon:null,children:[
          {id:"voltage",label:ko ? "전압" : "Voltage",icon:null,checked:voltage,run:()=>setVoltage(!voltage)},
          {id:"current",label:ko ? "전류" : "Current",icon:null,checked:current,run:()=>setCurrent(!current)},
          {id:"add",label:ko ? "파형에 추가" : "Add to waveform",icon:null,group:"chart",children:[
            {id:"graph",label:ko ? "그래프 1" : "Graph 1",icon:null,run:()=>setMenuResult(ko ? "그래프 1" : "Graph 1")},
            {id:"new",label:ko ? "새 그래프" : "New graph",icon:null,run:()=>setMenuResult(ko ? "새 그래프" : "New graph")},
          ]},
        ]},
        {id:"remove",label:ko ? "측정값 삭제" : "Remove measurement",icon:null,disabled:true,disabledReason:ko ? "저장한 측정값을 먼저 선택하세요" : "Select a saved measurement first",run:()=>{}},
      ]} />
      <ui.Button onClick={()=>setMenuResult("Inspected")}>Inspect measurement</ui.Button><output>{menuResult}</output></ui.Toolbar>
    <ui.Slider label="Visible range" min={0} max={4} value={range} onValueChange={setRange} disabled={state === "disabled"} />
    <SurfaceExamples invalid={state === "error"} />
    <ui.Notifications items={state === "error" ? [{id:"example-load",message:"Example load failure. Previous values are kept.",severity:"error"}] : []} />
    <ui.Chart title="Measurements" data={rows} xKey="time" yKey="value" kind={kind} baseline={15} />
    <ui.Chart title="Long time labels" data={Array.from({length:60}, (_, i) => ({time:`2026-11-13T00:${String(i).padStart(2,"0")}:00Z`,value:i}))} xKey="time" yKey="value" showValues={false} />
    <ui.Chart title="Empty measurements" data={[]} xKey="time" yKey="value" />
    <ui.DataTable title="Measurements" rowKey="time" selectedKey={selectedKey} onSelectRow={row=>setSelectedKey(row.time as number)} rows={rows} columns={["time", "value"]} fields={{ value: { type: "number" } }} />
    <ui.DataTable title="Wide measurements" columns={Array.from({length:12},(_,i)=>`Column ${i+1}`)} rows={[Object.fromEntries(Array.from({length:12},(_,i)=>[`Column ${i+1}`,`Value ${i+1}`]))]} />
    <ui.DataTable title="Long descriptions" columns={["description", "value"]} rows={[{description:"A long description with spaces. ".repeat(20),value:1},{description:"unbroken_identifier_".repeat(30),value:2}]} fields={{value:{type:"number"}}}/>
    {dialog}
  </ui.ScreenLayout>;
}

function MeasurementPreview({ values }: { values: number[] }) {
  const id = useId();
  const [threshold, setThreshold] = useState("15");
  const [loading, setLoading] = useState(false);
  const error = threshold.trim() && Number.isFinite(Number(threshold)) ? null : "Enter a number.";
  const matches = values.filter(value => value >= Number(threshold));
  return <div role="group" aria-label="Measurement preview">
    <label htmlFor={id + "-threshold"}>Threshold</label>
    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "var(--space-2)" }}>
      <ui.Input id={id + "-threshold"} style={{ width: "9em" }} value={threshold} onChange={event => setThreshold(event.target.value)}
        aria-invalid={!!error} aria-describedby={error ? id : undefined} />
      <ui.FieldError id={id}>{error}</ui.FieldError>
      <output style={{ width: "7ch" }}>{loading || error ? "—" : matches.length} of {values.length}</output>
      <span role="status" style={{ width: "8em" }}>{loading ? "Loading…" : error ? "Check threshold" : "Ready"}</span>
      <ui.Button disabled={!loading && !!error} onClick={() => setLoading(!loading)}>
        <span style={{ display: "grid" }}>
          <span aria-hidden={loading} style={{ gridArea: "1/1", visibility: loading ? "hidden" : "visible" }}>Simulate load</span>
          <span aria-hidden={!loading} style={{ gridArea: "1/1", visibility: loading ? "visible" : "hidden" }}>Finish</span>
        </span>
      </ui.Button>
    </div>
    <div style={{ height: "3lh", overflow: "auto" }}>
      {loading ? <ui.InPlaceStatus>Loading measurements…</ui.InPlaceStatus>
        : !error && <ui.InPlaceStatus>{matches.join(", ") || "No matches"}</ui.InPlaceStatus>}
    </div>
  </div>;
}

function SurfaceExamples({ invalid }: { invalid: boolean }) {
  const { i18n, t } = useTranslation();
  const korean = i18n.resolvedLanguage === "ko";
  const [dialogOpen, setDialogOpen] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compactAnchor, setCompactAnchor] = useState<HTMLButtonElement | null>(null);
  const [unit, setUnit] = useState("V");
  const [minimum, setMinimum] = useState("10");
  const [maximum, setMaximum] = useState(invalid ? "5" : "24");
  const [savedName, setNameValue] = useState<string>();
  const nameValue = savedName ?? (korean ? "측정 1" : "Measurement 1");
  const [draftName, setDraftName] = useState("");
  const errorId = useId();
  const compactErrorId = useId();
  const invalidRange = !maximum || Number(maximum) < Number(minimum);
  const title = korean ? "측정 범위 편집" : "Edit measurement range";
  const name = korean ? "측정 이름" : "Measurement name";
  const compactName = korean ? "촘촘한 측정 속성" : "Compact measurement properties";
  const closePopovers = () => { setPopoverOpen(false); setCompareOpen(false); };
  return <ui.Toolbar>
    <ui.Button onClick={() => { setMaximum(invalid ? "5" : "24"); setDialogOpen(true); }}>{title}</ui.Button>
    <ui.Dialog open={dialogOpen} onOpenChange={setDialogOpen} title={title} size="wide"
      actions={<><ui.Button onClick={() => setDialogOpen(false)}>{t("Cancel")}</ui.Button>
        <ui.Button variant="default" disabled={invalidRange} onClick={() => setDialogOpen(false)}>{t("Apply")}</ui.Button></>}>
      <div className="grid gap-4">
        <label>{korean ? "최솟값" : "Minimum"}<ui.Input type="number" value={minimum} onChange={event => setMinimum(event.target.value)} /></label>
        <label>{korean ? "최댓값" : "Maximum"}<ui.Input type="number" value={maximum} onChange={event => setMaximum(event.target.value)}
          aria-invalid={invalidRange || undefined} aria-describedby={invalidRange ? errorId : undefined} /></label>
        <ui.FieldError id={errorId}>{invalidRange ? (korean ? "최솟값 이상의 값을 입력하세요." : "Enter a value at least as large as the minimum.") : null}</ui.FieldError>
      </div>
    </ui.Dialog>
    <ui.Button ref={setAnchor} aria-label={name}
      onClick={() => { setDraftName(nameValue); setPopoverOpen(true); }}>{nameValue}</ui.Button>
    <ui.Popover anchor={anchor} open={popoverOpen || compareOpen} label={name} onOpenChange={(open, reason) => {
      if (compareOpen && reason === "focus") return;
      if (!open) closePopovers();
    }}>
      <label>{name}<ui.Input value={draftName} onChange={event => setDraftName(event.target.value)} /></label>
      <ui.Toolbar>
        <ui.Button onClick={closePopovers}>{t("Cancel")}</ui.Button>
        <ui.Button variant="default" disabled={!draftName.trim()}
          onClick={() => { setNameValue(draftName.trim()); closePopovers(); }}>{t("Apply")}</ui.Button>
      </ui.Toolbar>
    </ui.Popover>
    <ui.Button ref={setCompactAnchor} onClick={() => { setDraftName(nameValue); setCompareOpen(true); }}>{korean ? "팝오버 크기 비교" : "Compare popover sizes"}</ui.Button>
    <ui.Popover compact anchor={compactAnchor} open={compareOpen} side="right" align="start" label={compactName}
      onOpenChange={(open, reason) => { if (!open && reason !== "focus") closePopovers(); }}>
      <label>{korean ? "측정값" : "Reading"}<ui.Input compact type="number" defaultValue="18" /></label>
      <ui.Select compact label={korean ? "단위" : "Unit"} value={unit} onValueChange={setUnit} options={[{ value: "V", label: "V" }, { value: "mV", label: "mV" }]} />
      <label>{korean ? "상한" : "Upper limit"}<ui.Input compact type="number" defaultValue="12" aria-invalid="true" aria-describedby={compactErrorId} /></label>
      <ui.FieldError id={compactErrorId}>{korean ? "측정값 이상의 상한을 입력하세요." : "Enter a limit at least as large as the reading."}</ui.FieldError>
    </ui.Popover>
  </ui.Toolbar>;
}

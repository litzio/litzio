import { PanelScroll } from "../components/ui/scrollbar.tsx";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Plus, X, Maximize2, Copy, Download, Image } from "lucide-react";
import { Button } from "../components/ui/button.tsx";
import { i18n } from "../i18n.ts";
import { query, displayName, fullName, presetNames, selectedNames, type Info, type Preset, type Source, type Trace, type Measurement } from "./api.ts";
import { useConstants, useSeries } from "./useSeries.ts";
import { SignalPanel, useSignalPreference } from "./SignalPanel.tsx";
import { AxisDialog, Fold, LineSample, SplitSignal, SignalName, SignalColor, SignalPicker, Signals, type AxisEdit } from "./Controls.tsx";
import { groupTitle, shortNames } from "./names.ts";
import { NameText } from "./NameText.tsx";
import { Interval } from "./Interval.tsx";
import { at, span, type Range } from "./geometry.ts";
import { manualColors, presetColors, signalColors, signalDashes, valueAt, samples, visible, limits } from "./draw.ts";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../components/ui/dropdown-menu.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip.tsx";
import { MessageArea } from "../shell/MessageArea.tsx";
import { splitDocumentPath } from "../shell/document-path.ts";
import { ImageSizeMenu, ImageSizeDialog } from "./ImageSize.tsx";
import { graphImage, downloadPng, imageLayout, imageSize } from "./graph-image.ts";
import { PlotHover } from "./PlotHover.tsx";
import { createEmphasis } from "./emphasis.ts";
import { Plot, TimeAxis } from "./Plot.tsx";
import { unitSlot, Value, valueNameSlot } from "./Value.tsx";
import { Presets } from "./Presets.tsx";

type Graph = { names: string[]; fixed?: Range };

function graphsFrom(preset: Preset): Graph[] {
  return preset.graphs.map(({ signals, y }) => ({ names: signals, fixed: y }));
}

function graphLayout(graphs: Graph[], manual: Map<string, string>, previous?: { colors: Map<string, string>; dashes: Map<string, number> }) {
  const selected = [...new Set(graphs.flatMap((g) => g.names))];
  const colors = signalColors(selected, previous?.colors, manual);
  return { graphs, selected, colors, dashes: signalDashes(graphs.map(g => g.names), colors, previous?.dashes) };
}

export function Charts({ source, snapshot, header, preset, loading, correct, switchAxis, manual, setManual, displayNames, setDisplayNames }: {
  manual: Map<string, string>;
  setManual(colors: Map<string, string>): void;
  displayNames: Preset["displayNames"];
  setDisplayNames(names: Preset["displayNames"]): void;
  source: Source;
  snapshot: Info;
  header: React.ReactNode;
  preset?: Preset;
  loading: boolean;
  correct(message: string): void;
  switchAxis(preset: Preset): Promise<void>;
}) {
  const { groups } = snapshot;
  // During conversion a declared group may still be waiting for its first samples.
  const axes = groups.map(g => g.axis).filter(a => Number.isFinite(a.start) && Number.isFinite(a.end));
  const axis = { start: Math.min(...axes.map(a => a.start)), end: Math.max(...axes.map(a => a.end)) };
  const { conversion } = snapshot;
  const names = useMemo(() => groups.flatMap(g => g.signals.map(s => s.name)), [groups]);
  const short = useMemo(() => shortNames(groups.map((group, i) => ({
    name: group.name, title: groupTitle(group, i), names: group.signals.map(s => s.name),
  }))), [groups, i18n.language]);
  const { steps, units, valueNames } = useMemo(() => {
    const signals = groups.flatMap(g => g.signals);
    return {
      steps: new Set(signals.filter(s => s.kind !== "analog").map(s => s.name)),
      units: new Map(signals.flatMap(s => s.unit?.trim() ? [[s.name, s.unit.trim()] as const] : [])),
      valueNames: new Map(signals.flatMap(s => s.valueNames?.length
        ? [[s.name, new Map(s.valueNames.map(({ value, name }) => [value, name]))] as const] : [])),
    };
  }, [groups]);
  const full: Range =
    axis.end > axis.start
      ? [axis.start, axis.end]
      : axis.start === Number.MAX_SAFE_INTEGER
        ? [axis.start - 1, axis.start]
        : [axis.start, axis.start + 1];
  const [{ graphs, selected, colors, dashes }, setLayout] = useState(() =>
    graphLayout(preset ? graphsFrom(preset) : [{ names: names.slice(0, 1) }], manual),
  );
  const [removed, setRemoved] = useState<string[]>([]);
  const unavailable = selected.filter(name => !names.includes(name));
  if (unavailable.length) {
    setRemoved(unavailable);
    setGraphs(graphs.map(g => ({ ...g, names: g.names.filter(n => names.includes(n)) })));
  }
  function setGraphs(next: Graph[]) {
    setLayout(graphLayout(next, manual, { colors, dashes }));
  }
  function chooseColor(name: string, token?: string) {
    const next = new Map(manual);
    if (token) next.set(name, token);
    else next.delete(name);
    const retained = { colors: new Map(colors), dashes: new Map(dashes) };
    retained.colors.delete(name);
    retained.dashes.delete(name);
    setManual(next);
    setLayout(graphLayout(graphs, next, retained));
  }
  const [active, select] = useState(0);
  const [sidebar, setSidebar] = useState(!preset?.collapsed?.includes("signals"));
  const [table, setTable] = useState(!preset?.collapsed?.includes("table"));
  const [drag, setDrag] = useState<string>();
  const [target, setTarget] = useState<number>();
  const [edit, setEdit] = useState<AxisEdit>();
  const [tool, setTool] = useState<number>();
  const [width, resize] = useState(0);
  const [zoomed, zoom] = useState<Range>();
  const range = zoomed ?? full;
  const [cursors, move] = useState<Range>(() =>
    axis.start === axis.end ? [axis.start, axis.end] : [at(0.3, full), at(0.65, full)],
  );
  const digits = Math.min(
    17,
    Math.max(7, Math.ceil(Math.log10(Math.max(...cursors.map(Math.abs), 1) / span(range))) + 6),
  );
  const view = useSeries<Trace>(source, snapshot, selected, range, width);
  // A wide file needs extrema only, not the sample times and pixel buckets computed by view.
  const summary = useConstants(source, snapshot, names, full, view.pending);
  const foldable = useMemo(() => {
    const constants = new Set<string>();
    const empty = new Set<string>();
    const shown = new Set(selected);
    for (const row of summary.data ?? []) {
      if (shown.has(row.name)) continue;
      if (row.count === 0) empty.add(row.name);
      else if (row.min === row.max) constants.add(row.name);
    }
    return { constants, empty, hasEmpty: summary.data?.some(row => row.count === 0) };
  }, [summary.data, selected]);
  const series = useMemo(() => new Map(view.data?.map((trace) => [trace.name, samples(trace)])), [view.data]);
  const stats = useSeries<Measurement>(source, snapshot, table && !(source.reader && conversion.state === "partial") ? selected : [], [
    Math.min(...cursors),
    Math.max(...cursors),
  ]);
  const signalLabel = (name: string) => displayName(name, displayNames, short.file.get(name));
  const fullLabel = (name: string) => fullName(name, displayNames);
  const token = (name: string) => colors.get(name)!;
  const dash = (name: string) => dashes.get(name)!;
  const root = useRef<HTMLDivElement>(null);
  const stack = useRef<HTMLDivElement>(null);
  const [emphasis] = useState(createEmphasis);
  const emphasize = () => emphasis.update(root.current!);
  const moved = useRef(false);
  useLayoutEffect(() => {
    if (moved.current) {
      moved.current = false;
      const title = stack.current!.querySelector<HTMLElement>(".series-row > [aria-current]")!;
      title.focus();
      title.closest("section")!.scrollIntoView({ block: "nearest" });
    }
    emphasize();
  });
  const [feedback, report] = useState({ error: "", notice: "", id: 0 });
  // The automatic axis follows the received view, so it stays still and costs nothing while the plot is dragged.
  // Before the first view there are no points to fit.
  const fitted = useMemo(() => graphs.map(g => limits(g.names.map(name =>
    visible({ points: series.get(name) ?? [], step: steps.has(name) }, view.range ?? [0, 0])))), [graphs, series, steps, view.range]);
  const plots = graphs.map((g, i) => {
    const lines = g.names.map(name => ({ name, points: series.get(name) ?? [], token: token(name), dash: dash(name), step: steps.has(name), label: signalLabel(name) }));
    const unit = units.get(g.names[0]);
    return { lines, unit: g.names.every(name => units.get(name) === unit) ? unit : undefined, y: g.fixed ?? fitted[i] };
  });

  const [savedSize, rememberSize] = useSignalPreference("imageSize");
  const size = imageSize(savedSize);
  const [custom, setCustom] = useState(false);
  const [exporting, setExporting] = useState(false);

  async function exportImage(action: "copy" | "save", index?: number) {
    if (exporting) return;
    setExporting(true);
    const file = splitDocumentPath(source.path).name;
    let error = "", notice = "";
    try {
      const canvases = stack.current!.querySelectorAll("canvas");
      const targets = plots.flatMap((plot, i) => index === undefined || index === i
        ? [{ ...plot, canvas: canvases[i], title: i18n.t("Graph {{n}}", { n: i + 1 }) }] : []);
      const fixed = size === "screen" ? undefined : imageLayout(size);
      const signals = index === undefined ? selected : graphs[index].names;
      async function render() {
        if (fixed && signals.length) {
          const traces: Trace[] = await query(source, snapshot, signals, range, fixed.queryWidth, new AbortController().signal);
          const points = new Map(traces.map(trace => [trace.name, samples(trace)]));
          for (const target of targets) {
            target.lines = target.lines.map(line => ({ ...line, points: points.get(line.name) ?? [] }));
          }
        }
        return graphImage(file, targets, range, cursors, fixed, index === undefined);
      }
      if (action === "copy") {
        const png = render();
        try {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        } catch (cause) {
          // A rejected PNG promise is a rendering failure, even if write also rejects.
          await png;
          error = i18n.t("Could not copy the image. Try saving as PNG.");
          throw cause;
        }
        notice = i18n.t("Image copied.");
      } else {
        const png = await render();
        error = i18n.t("Could not download the PNG.");
        downloadPng(png, file + (index === undefined ? "-all" : "-graph-" + (index + 1)) + ".png");
        notice = i18n.t("PNG download started.");
      }
      error = "";
    } catch {
      error ||= i18n.t("Could not create the graph image.");
    }
    setExporting(false);
    report(previous => ({ error, notice, id: previous.id + 1 }));
  }

  function change(i: number, g: Graph) {
    setGraphs(graphs.map((old, index) => (index === i ? g : old)));
  }
  function toggle(i: number, name: string) {
    const g = graphs[i];
    change(i, { ...g, names: g.names.includes(name) ? g.names.filter((n) => n !== name) : [...g.names, name] });
  }
  function add(values: string[]) {
    select(graphs.length);
    setGraphs([...graphs, { names: values }]);
  }
  function split(i: number, name: string) {
    moved.current = true;
    select(i + 1);
    setGraphs(graphs.flatMap((g, index) => index === i
      ? [{ ...g, names: g.names.filter(n => n !== name) }, { names: [name] }] : [g]));
  }
  function drop(i: number) {
    return {
      "data-drop": target === i || undefined,
      onDragOver(e: React.DragEvent) {
        if (!drag || !names.includes(drag)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setTarget(i);
      },
      onDrop(e: React.DragEvent) {
        if (!drag || !names.includes(drag)) return;
        e.preventDefault();
        e.stopPropagation();
        if (i === graphs.length) add([drag]);
        else {
          if (!graphs[i].names.includes(drag)) toggle(i, drag);
          select(i);
        }
        setDrag(undefined);
        setTarget(undefined);
      },
    };
  }
  function reset() {
    zoom(undefined);
    setTool(undefined);
  }
  const slot = unitSlot(selected, units);
  const cursorName = valueNameSlot(selected, valueNames);
  const error = view.error || summary.error || (table && stats.error);
  return (
    <PanelScroll viewport={<div ref={root} className="series-view type-body"
      onPointerOver={emphasize} onPointerLeave={emphasize} onFocus={emphasize} onBlur={emphasize} />}>
      <MessageArea key={feedback.id} error={feedback.error} notice={feedback.notice}
        onNoticeExpired={() => report(previous => ({ ...previous, notice: "" }))} />
      <div className="series-row series-tools">
        <div>
          <Fold side open={sidebar} toggle={() => setSidebar(!sidebar)} />
          {header}
          {conversion.state === "partial" && (
            <span role="status">
              {i18n.t("Converting")} {conversion.size && conversion.bytes !== undefined ? Number(((conversion.bytes / conversion.size) * 100).toFixed(1)) + "%" : null}
            </span>
          )}
        </div>
        <div>
          <Button size="sm" variant="outline" onClick={() => add([])}>
            <Plus />
            {i18n.t("Add graph")}
          </Button>
          <Button size="sm" variant="outline" onClick={reset}>
            <Maximize2 />
            {i18n.t("Fit time axis")}
          </Button>
          {["A", "B"].map((letter, i) => (
            <Button
              key={letter}
              size="sm"
              variant="outline"
              aria-pressed={tool === i}
              onClick={() => setTool(tool === i ? undefined : i)}
            >
              {i18n.t("Cursor {{letter}}", { letter })}
            </Button>
          ))}
        </div>
        {(!!removed.length || error) && <div className="series-notes">
          {!!removed.length && <span role="status" title={removed.join(", ")}>{i18n.t("Removed signals: {{names}}", { names: removed.map(name => displayName(name, displayNames)).join(", ") })}</span>}
          {error && <span role="alert">{error}</span>}
        </div>}
        <div className="series-end">
          <Presets
            source={source}
            revision={snapshot.receipt.revision}
            correct={correct}
            disabled={loading}
            layout={{
              csv: snapshot.csv,
              timeColumn: source.timeColumn,
              graphs: graphs.filter(g => g.names.length).map(g => ({ signals: g.names, y: g.fixed })),
              colors: presetColors(selected, manual),
              displayNames: selectedNames(selected, displayNames),
              collapsed: [...(!sidebar ? ["signals" as const] : []), ...(!table ? ["table" as const] : [])],
            }}
            apply={async next => {
              if (!source.reader && (next.csv || next.timeColumn && next.timeColumn !== snapshot.timeColumn)) return switchAxis(next);
              const chosen = manualColors(next);
              setManual(chosen);
              setDisplayNames(presetNames(next));
              setLayout(graphLayout(graphsFrom(next), chosen));
              select(0);
              setSidebar(!next.collapsed?.includes("signals"));
              setTable(!next.collapsed?.includes("table"));
            }}
          />
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button size="sm" variant="outline" />}>
              <Image />
              <span className="grid">
                <span className="col-start-1 row-start-1" style={{ visibility: exporting ? "hidden" : "visible" }}>{i18n.t("Graph images")}</span>
                <span className="col-start-1 row-start-1" style={{ visibility: exporting ? "visible" : "hidden" }}>{i18n.t("Creating image…")}</span>
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={exporting} onClick={() => exportImage("copy")}><Copy />{i18n.t("Copy all graphs as image")}</DropdownMenuItem>
              <DropdownMenuItem disabled={exporting} onClick={() => exportImage("save")}><Download />{i18n.t("Save all graphs as PNG")}</DropdownMenuItem>
              <ImageSizeMenu size={size} choose={rememberSize} custom={() => setCustom(true)} />
            </DropdownMenuContent>
          </DropdownMenu>
          {custom && <ImageSizeDialog size={size} close={() => setCustom(false)} apply={rememberSize} />}
        </div>
      </div>
      <div className="series-main">
        <SignalPanel open={sidebar}>
          <div className="type-item-name">{i18n.t("Add to graph {{n}}", { n: active + 1 })}</div>
          <Signals source={source}
            groups={groups} displayNames={displayNames} shortNames={short.list}
            foldable={foldable}
            graph={active} graphs={graphs} colors={colors} styles={dashes}
            toggle={(name) => toggle(active, name)}
            drag={(name) => {
              setDrag(name);
              setTarget(undefined);
            }}
          />
          {!!snapshot.excluded?.length && <details className="max-h-[40%] overflow-auto [overflow-wrap:anywhere]">
            <summary className="cursor-pointer">{i18n.t("Excluded columns ({{n}})", { n: snapshot.excluded.length })}</summary>
            {snapshot.excluded.map(item => <div key={item.name} className="mt-2">
              {item.name} · {item.reason === "empty" ? i18n.t("Empty column") : i18n.t("First text at row {{n}}", { n: item.row })}
            </div>)}
          </details>}
        </SignalPanel>
        <div className="series-content">
          <PlotHover graphs={graphs} series={series} colors={colors} dashes={dashes} label={signalLabel} steps={steps} units={units} valueNames={valueNames} range={range} digits={digits} pending={view.pending}>
            <PanelScroll viewport={<div ref={stack} className="series-stack" />}>
              {graphs.map((g, i) => {
                const label = i18n.t("Graph {{n}}", { n: i + 1 });
                const copy = i18n.t("Copy graph {{n}} as image", { n: i + 1 });
                const pick = i18n.t("Select signals for graph {{n}}", { n: i + 1 });
                return (
                  <section key={i} {...drop(i)}>
                    <div className="series-row">
                      <Button size="sm" variant="ghost" aria-current={active === i || undefined} onClick={() => select(i)}>
                        {label}
                      </Button>
                      <div className="series-tags">
                        {g.names.map((name) => (
                          <div key={name} data-signal={name}>
                            <SignalColor
                              name={fullLabel(name)}
                              token={token(name)}
                              dash={dash(name)}
                              automatic={!manual.has(name)}
                              choose={(color) => chooseColor(name, color)}
                            />
                            <SignalName name={fullLabel(name)} label={signalLabel(name)} token={token(name)} change={value => {
                              const next = { ...displayNames, [name]: value };
                              if (!value || value === short.file.get(name)) delete next[name];
                              setDisplayNames(next);
                            }} />
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              style={{ color: "var(" + token(name) + ")" }}
                              onClick={() => toggle(i, name)}
                              aria-label={i18n.t("Remove {{name}}", { name: fullLabel(name) })}
                            >
                              <X />
                            </Button>
                            {g.names.length > 1 && <SplitSignal name={fullLabel(name)} run={() => split(i, name)} />}
                          </div>
                        ))}
                        <SignalPicker label={pick} open={() => select(i)}>
                          <Signals
                            groups={groups} displayNames={displayNames} shortNames={short.list}
                            foldable={foldable}
                            graph={i} graphs={graphs} colors={colors} styles={dashes}
                            toggle={(name) => toggle(i, name)}
                          />
                        </SignalPicker>
                      </div>
                      <div className="series-actions">
                        <Button size="sm" variant="ghost" onClick={() => setEdit({ graph: i, bounds: plots[i].y })}>
                          {i18n.t(g.fixed ? "Y fixed" : "Y auto")}
                        </Button>
                        <Tooltip>
                          <TooltipTrigger render={<Button size="icon-sm" variant="ghost" disabled={exporting} aria-label={copy} onClick={() => exportImage("copy", i)} />}>
                            <Copy />
                          </TooltipTrigger>
                          {/* Above, it would cover the toolbar buttons. */}
                          <TooltipContent side="bottom">{copy}</TooltipContent>
                        </Tooltip>
                        {graphs.length > 1 && (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={i18n.t("Remove graph {{n}}", { n: i + 1 })}
                            onClick={() => {
                              setGraphs(graphs.filter((_, j) => i !== j));
                              select(Math.max(0, active - (active >= i ? 1 : 0)));
                            }}
                          >
                            <X />
                          </Button>
                        )}
                      </div>
                    </div>
                    <Plot
                      label={label}
                      range={range}
                      full={full}
                      y={plots[i].y}
                      actions={[
                        { id: "copy", icon: <Copy />, label: i18n.t("Copy image"), run: () => exportImage("copy", i) },
                        { id: "png", icon: <Download />, label: i18n.t("Save as PNG"), run: () => exportImage("save", i) },
                      ]}
                      cursors={cursors}
                      tool={tool}
                      lines={plots[i].lines}
                      unit={plots[i].unit}
                      emphasis={emphasis}
                      resize={resize}
                      zoom={(bounds) => (bounds ? zoom(bounds) : reset())}
                      zoomY={(fixed) => change(i, { ...g, fixed })}
                      move={move}
                      activate={() => select(i)}
                      edit={(y) => setEdit(y ? { graph: i, bounds: y } : { bounds: range })}
                    />
                  </section>
                );
              })}
              <TimeAxis range={range} full={full} zoom={zoom} edit={() => setEdit({ bounds: range })} />
            </PanelScroll>
            {drag && (
              <div className="series-new" {...drop(graphs.length)}>
                {i18n.t("Drop on a new graph")}
              </div>
            )}
          </PlotHover>
          <Interval open={table} toggle={() => setTable(!table)} cursors={cursors} digits={digits} full={full} move={move} zoom={zoom} />
          {table && (
            <div className="series-table">
              <table aria-label={i18n.t("Interval measurements")}>
                <thead>
                  <tr>
                    {[
                      i18n.t("Signal"),
                      "A ≈",
                      "B ≈",
                      "B − A ≈",
                      i18n.t("Mean"),
                      "RMS",
                      i18n.t("Minimum value"),
                      i18n.t("Maximum value"),
                    ].map((h, i) => (
                      <th key={h}>{h}{cursorName && (i === 1 || i === 2) && <span className="series-value-name" />}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {selected.map((name) => {
                    const points = series.get(name) ?? [];
                    const [a, b] = cursors.map((t) => (t < range[0] || t > range[1] ? undefined : valueAt(points, t, steps.has(name))));
                    const cell = (value?: number | string | null, valueName?: string) =>
                      <td><Value value={value} unit={units.get(name)} slot={slot} valueName={valueName} /></td>;
                    const row = stats.data?.find((r) => r.name === name);
                    const homes = graphs.length > 1 ? graphs.flatMap((g, i) => g.names.includes(name) ? [i + 1] : []) : [];
                    const places = homes.length ? i18n.t("In graph {{list}}", { list: homes.join(", ") }) : undefined;
                    return (
                      <tr key={name}>
                        <th scope="row" title={fullLabel(name)} aria-label={fullLabel(name)} aria-description={places} style={{ color: "var(" + token(name) + ")" }}>
                          <div data-signal={name} tabIndex={0}>
                            {places && <span className="type-helper" title={places}>G{homes[0]}</span>}
                            <LineSample token={token(name)} dash={dash(name)} /><NameText>{signalLabel(name)}</NameText></div>
                        </th>
                        {cell(a, cursorName?.(name, a))}
                        {cell(b, cursorName?.(name, b))}
                        {cell(a === undefined || b === undefined ? undefined : b - a)}
                        {stats.converting || source.reader && conversion.state === "partial" ? (
                          <td colSpan={4}>{i18n.t("Converting")}</td>
                        ) : (
                          <>
                            {cell(row?.mean)}
                            {cell(row?.rms)}
                            {cell(row?.min)}
                            {cell(row?.max)}
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      {edit && (
        <AxisDialog
          edit={edit}
          close={() => setEdit(undefined)}
          apply={(bounds) => {
            if (edit.graph === undefined) zoom(bounds);
            else change(edit.graph, { ...graphs[edit.graph], fixed: bounds });
            setEdit(undefined);
          }}
        />
      )}
    </PanelScroll>
  );
}

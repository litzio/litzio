import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, X, Maximize2 } from "lucide-react";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { Button } from "../components/ui/button.tsx";
import { SelectControl } from "../components/ui/settings.tsx";
import { i18n } from "../i18n.ts";
import { info, QueryError, type Info, type Preset, type Source, type Trace, type Measurement } from "./api.ts";
import { problem, useConstants, useProgress, useSeries } from "./useSeries.ts";
import { AxisDialog, Fold, SignalColor, Signals, type AxisEdit } from "./Controls.tsx";
import { at, span, type Range } from "./geometry.ts";
import { signalColors, format, nearest, samples, limits } from "./draw.ts";
import { Plot } from "./Plot.tsx";
import { Presets } from "./Presets.tsx";
import "./viewer.css";

type Graph = { names: string[]; fixed?: Range };
type Props = Source & { initial: Info };

export default function Viewer({ client, path, initial }: Props) {
  useTranslation();
  const [manual, setManual] = useState(() => new Map<string, string>());
  const [current, setCurrent] = useState<{ initial: Info; timeColumn?: string; preset?: Preset }>({ initial });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const source = useMemo(() => ({ client, path, timeColumn: current.timeColumn }), [client, path, current]);
  const { snapshot, error: failure } = useProgress(source, current.initial);
  const { axis, signals } = snapshot.groups[0];

  async function changeAxis(name: string, preset?: Preset) {
    setError("");
    setLoading(true);
    const timeColumn = name === initial.groups[0].axis.name ? undefined : name;
    try {
      const next = await info(source, timeColumn);
      if (preset && next.receipt.revision !== snapshot.receipt.revision) throw new QueryError("changed", "changed");
      setCurrent({ initial: next, timeColumn, preset });
    } catch (e) {
      if (preset) throw e;
      setError(problem(e));
    } finally {
      setLoading(false);
    }
  }
  if (failure) return <div role="alert">{failure}</div>;
  return (
    <Charts
      key={axis.name}
      manual={manual}
      setManual={setManual}
      source={source}
      snapshot={snapshot}
      preset={current.preset}
      defaultAxis={initial.groups[0].axis.name}
      loading={loading}
      switchAxis={changeAxis}
      header={
        <>
          <label>
            {i18n.t("Time axis")}
            <SelectControl
              compact
              disabled={loading}
              value={axis.name}
              onValueChange={changeAxis}
              options={[axis, ...signals].map(({ name }) => ({ value: name, label: name }))}
            />
          </label>
          {error && <span role="alert">{error}</span>}
        </>
      }
    />
  );
}

function graphsFrom(preset: Preset): Graph[] {
  return preset.graphs.map(({ signals, y }) => ({ names: signals, fixed: y }));
}

function graphLayout(graphs: Graph[], manual: Map<string, string>, previous?: Map<string, string>) {
  const selected = [...new Set(graphs.flatMap((g) => g.names))];
  return { graphs, selected, colors: signalColors(selected, previous, manual) };
}

function Charts({ source, snapshot, header, preset, defaultAxis, loading, switchAxis, manual, setManual }: {
  manual: Map<string, string>;
  setManual(colors: Map<string, string>): void;
  source: Source;
  snapshot: Info;
  header: React.ReactNode;
  preset?: Preset;
  defaultAxis: string;
  loading: boolean;
  switchAxis(name: string, preset: Preset): Promise<void>;
}) {
  const { axis, signals } = snapshot.groups[0];
  const { conversion } = snapshot;
  const names = useMemo(() => signals.map((s) => s.name), [signals]);
  const full: Range =
    axis.end > axis.start
      ? [axis.start, axis.end]
      : axis.start === Number.MAX_SAFE_INTEGER
        ? [axis.start - 1, axis.start]
        : [axis.start, axis.start + 1];
  const [{ graphs, selected, colors }, setLayout] = useState(() =>
    graphLayout(preset ? graphsFrom(preset) : [{ names: names.slice(0, 1) }], manual),
  );
  function setGraphs(next: Graph[]) {
    setLayout(graphLayout(next, manual, colors));
  }
  function chooseColor(name: string, token?: string) {
    const next = new Map(manual);
    if (token) next.set(name, token);
    else next.delete(name);
    const retained = new Map(colors);
    retained.delete(name);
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
    const constants = new Set(summary.data?.filter((s) => s.count > 0 && s.min === s.max).map((s) => s.name));
    for (const name of selected) constants.delete(name);
    return constants;
  }, [summary.data, selected]);
  const series = useMemo(() => new Map(view.data?.map((trace) => [trace.name, samples(trace)])), [view.data]);
  const stats = useSeries<Measurement>(source, snapshot, table ? selected : [], [
    Math.min(...cursors),
    Math.max(...cursors),
  ]);
  const token = (name: string) => colors.get(name)!;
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
  function drop(i: number) {
    return {
      "data-drop": target === i || undefined,
      onDragOver(e: React.DragEvent) {
        if (!drag) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setTarget(i);
      },
      onDrop(e: React.DragEvent) {
        if (!drag) return;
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
  const error = view.error || summary.error || (table && stats.error);
  return (
    <div className="series-view type-body">
      <div className="series-row series-tools">
        <Fold side open={sidebar} toggle={() => setSidebar(!sidebar)} />
        {header}
        <Presets
          source={source}
          revision={snapshot.receipt.revision}
          disabled={loading}
          layout={{
            timeColumn: source.timeColumn,
            graphs: graphs.filter(g => g.names.length).map(g => ({ signals: g.names, y: g.fixed })),
            collapsed: [...(!sidebar ? ["signals" as const] : []), ...(!table ? ["table" as const] : [])],
          }}
          apply={async next => {
            const name = next.timeColumn ?? defaultAxis;
            if (name !== axis.name) return switchAxis(name, next);
            setLayout(graphLayout(graphsFrom(next), manual));
            select(0);
            setSidebar(!next.collapsed?.includes("signals"));
            setTable(!next.collapsed?.includes("table"));
          }}
        />
        <Button size="sm" variant="outline" onClick={() => add([])}>
          <Plus />
          {i18n.t("Add graph")}
        </Button>
        <Button size="sm" variant="ghost" onClick={reset}>
          <Maximize2 />
          {i18n.t("Fit time axis")}
        </Button>
        {["A", "B"].map((letter, i) => (
          <Button
            key={letter}
            size="sm"
            variant={tool === i ? "default" : "outline"}
            aria-pressed={tool === i}
            onClick={() => setTool(tool === i ? undefined : i)}
          >
            {i18n.t("Cursor {{letter}}", { letter })}
          </Button>
        ))}
        {conversion.state === "partial" && (
          <span role="status">
            {i18n.t("Converting")} {Number(((conversion.bytes / conversion.size) * 100).toFixed(1))}%
          </span>
        )}
        {error && <span role="alert">{error}</span>}
      </div>
      <div className="series-main">
        <aside hidden={!sidebar}>
          <div className="type-item-name">{i18n.t("Add to graph {{n}}", { n: active + 1 })}</div>
          <Signals
            names={names}
            foldable={foldable}
            chosen={graphs[active].names}
            toggle={(name) => toggle(active, name)}
            drag={(name) => {
              setDrag(name);
              setTarget(undefined);
            }}
          />
        </aside>
        <div className="series-plots">
          <div className="series-stack">
            {graphs.map((g, i) => {
              const label = i18n.t("Graph {{n}}", { n: i + 1 });
              const pick = i18n.t("Select signals for graph {{n}}", { n: i + 1 });
              return (
                <section key={i} {...drop(i)}>
                  <div className="series-row">
                    <Button size="sm" variant={active === i ? "default" : "ghost"} onClick={() => select(i)}>
                      {label}
                    </Button>
                    <Popover>
                      <BasePopover.Trigger
                        render={<Button size="icon-sm" variant="ghost" aria-label={pick} onClick={() => select(i)} />}
                      >
                        <Plus />
                      </BasePopover.Trigger>
                      <PopoverContent align="start" className="series-picker" aria-label={pick}>
                        <div className="type-item-name">{pick}</div>
                        <Signals
                          names={names}
                          foldable={foldable}
                          chosen={g.names}
                          toggle={(name) => toggle(i, name)}
                        />
                      </PopoverContent>
                    </Popover>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setEdit({ graph: i, bounds: g.fixed ?? limits(g.names.map((n) => series.get(n) ?? [])) })
                      }
                    >
                      {i18n.t(g.fixed ? "Y fixed" : "Y auto")}
                    </Button>
                    <div className="series-tags">
                      {g.names.map((name) => (
                        <div key={name} className="flex min-w-0 items-center">
                          <SignalColor
                            name={name}
                            token={token(name)}
                            automatic={!manual.has(name)}
                            choose={(color) => chooseColor(name, color)}
                          />
                          <Button
                            size="sm"
                            variant="ghost"
                            style={{ color: "var(" + token(name) + ")" }}
                            onClick={() => toggle(i, name)}
                            aria-label={i18n.t("Remove {{name}}", { name })}
                          >
                            <span title={name}>{name}</span>
                            <X />
                          </Button>
                        </div>
                      ))}
                    </div>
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
                  <Plot
                    label={label}
                    range={range}
                    full={full}
                    fixed={g.fixed}
                    cursors={cursors}
                    tool={tool}
                    lines={g.names.map((name) => ({ points: series.get(name) ?? [], token: token(name) }))}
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
          </div>
          {drag && (
            <div className="series-new" {...drop(graphs.length)}>
              {i18n.t("Drop on a new graph")}
            </div>
          )}
        </div>
      </div>
      <div className="series-row series-tools">
        <Fold open={table} toggle={() => setTable(!table)} />
        <span title={String(cursors[0])}>A {Number(cursors[0].toPrecision(digits))}</span>
        <span title={String(cursors[1])}>B {Number(cursors[1].toPrecision(digits))}</span>
        <span>Δt {format(cursors[1] - cursors[0])}</span>
      </div>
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
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {selected.map((name) => {
                const points = series.get(name) ?? [];
                const [a, b] = cursors.map((t) => (t < range[0] || t > range[1] ? undefined : nearest(points, t)));
                const row = stats.data?.find((r) => r.name === name);
                return (
                  <tr key={name}>
                    <th scope="row" style={{ color: "var(" + token(name) + ")" }}>
                      <span className="series-swatch" /> {name}
                    </th>
                    <td>{format(a)}</td>
                    <td>{format(b)}</td>
                    <td>{format(a === undefined || b === undefined ? undefined : b - a)}</td>
                    {stats.converting ? (
                      <td colSpan={4}>{i18n.t("Converting")}</td>
                    ) : (
                      <>
                        <td>{format(row?.mean)}</td>
                        <td>{format(row?.rms)}</td>
                        <td>{format(row?.min)}</td>
                        <td>{format(row?.max)}</td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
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
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import {
  Plus,
  X,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelBottomClose,
  PanelBottomOpen,
} from "lucide-react";
import type { HostClient } from "../host-client.ts";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "../components/ui/dialog.tsx";
import { Popover as Primitive } from "@base-ui/react/popover";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import "./timeseries.css";

type Props = { client: HostClient; root: string; path: string };
type Signal = { name: string; lo: number; hi: number; step: boolean };
type Result = { columns?: Signal[]; progress: number; rows?: number[][] };
const palette = ["accent-blue", "danger", "success", "accent-violet", "warning", "accent-plum", "accent-teal"];
const fmt = (n?: number, digits = 6) => (n == null ? "—" : String(Number(n.toPrecision(digits))));
const left = 84,
  right = 24;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

type Bounds = [number, number];
const bottomMargin = 28;

function ticks(min: number, max: number, count: number) {
  const target = (max - min) / Math.max(2, count);
  const exponent = Math.floor(Math.log10(target));
  const unit = 10 ** exponent;
  const multiple = [1, 2, 5, 10].find((n) => n * unit >= target) ?? 10;
  const step = multiple * unit;
  const digits = Math.max(0, -exponent - (multiple === 10 ? 1 : 0));
  // Index the grid directly so panning never accumulates rounding errors.
  const first = Math.ceil(min / step - 1e-8);
  const last = Math.floor(max / step + 1e-8);
  const result = [];
  for (let j = 0; j <= last - first && j <= count + 2; j++) {
    const value = (first + j) * step;
    result.push({ value, label: value.toFixed(Math.min(100, digits)) });
  }
  return result;
}

type AxisEdit = { graph?: number; bounds: Bounds; apply: (bounds?: Bounds) => void };

function AxisDialog({ edit, close }: { edit: AxisEdit; close: () => void }) {
  const [error, setError] = useState("");
  const horizontal = edit.graph === undefined;
  const labels = horizontal ? ["시작", "끝"] : ["최소", "최대"];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent>
        <DialogTitle>{horizontal ? "X축 범위 · 모든 그래프" : `Y축 범위 · 그래프 ${edit.graph! + 1}`}</DialogTitle>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const [low, high] = Array.from(
              e.currentTarget.querySelectorAll("input"),
              (input) => input.valueAsNumber,
            );
            if (!Number.isFinite(low) || !Number.isFinite(high) || !Number.isFinite(high - low))
              return setError("범위에 숫자를 입력하세요.");
            if (low >= high)
              return setError(
                horizontal ? "끝 값을 시작 값보다 크게 입력하세요." : "최댓값을 최솟값보다 크게 입력하세요.",
              );
            edit.apply([low, high]);
            close();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            {labels.map((label, i) => (
              <label key={label} className="grid gap-2">
                {label}
                <Input
                  type="number"
                  step="any"
                  defaultValue={edit.bounds[i]}
                  aria-invalid={!!error}
                  onChange={() => setError("")}
                />
              </label>
            ))}
          </div>
          {error && (
            <div role="alert" className="text-destructive">
              {error}
            </div>
          )}
          <DialogFooter>
            {!horizontal && (
              <Button
                type="button"
                variant="outline"
                className="mr-auto"
                onClick={() => {
                  edit.apply();
                  close();
                }}
              >
                자동
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={close}>
              취소
            </Button>
            <Button type="submit">{horizontal ? "적용" : "고정"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

async function request({ client, path, root }: Props, params: object, measure = false): Promise<Result> {
  const res = await client.request("/api/timeseries/" + (measure ? "measure" : "view"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, root, ...params }),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.message ?? result.error ?? "CSV를 읽지 못했습니다.");
  return result;
}
export default function Timeseries(props: Props) {
  const [info, setInfo] = useState<Result>();
  const [error, setError] = useState("");
  const [axis, setAxis] = useState("");
  useEffect(() => {
    let stopped = false,
      timer: number;
    async function load() {
      try {
        const next = await request(props, {});
        if (stopped) return;
        setInfo((prev) => (prev?.columns && next.progress < 100 ? { ...prev, progress: next.progress } : next));
        if (next.progress < 100) timer = window.setTimeout(load, 700);
      } catch (e) {
        if (!stopped) setError(String(e));
      }
    }
    void load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [props.path, props.client, props.root]);
  const columns = info?.columns;
  const time =
    columns?.find((c) => c.name === axis) ?? columns?.find((c) => /elapsed/i.test(c.name)) ?? columns?.[0];
  return (
    <div className="ts-view type-body">
      {error ? (
        <div role="alert">{error}</div>
      ) : (
        <>
          {info?.progress !== 100 && (
            <div className="ts-row">
              CSV 변환 중 <progress max={100} value={info?.progress ?? 0} />
              {info?.progress ?? 0}% {time && "· 처음 10만 행 미리보기"}
            </div>
          )}
          {time && columns && (
            <Plots
              key={props.path + time.name}
              {...props}
              columns={columns}
              time={time}
              preview={info?.progress !== 100}
              setAxis={setAxis}
            />
          )}
        </>
      )}
    </div>
  );
}

function SignalList({
  signals,
  selected,
  toggle,
  drag,
}: {
  signals: Signal[];
  selected: string[];
  toggle: (name: string) => void;
  drag?: (name?: string) => void;
}) {
  const [filter, search] = useState("");
  const matches = signals.filter((c) => c.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const list = (constant: boolean) =>
    matches
      .filter((c) => (c.lo === c.hi) === constant)
      .map(({ name }) => (
        <label
          key={name}
          title={name}
          draggable={!!drag}
          onDragStart={(e) => {
            if (!drag) return;
            e.dataTransfer.effectAllowed = "copy";
            e.dataTransfer.setData("application/x-litzio-signal", name);
            drag(name);
          }}
          onDragEnd={() => drag?.()}
        >
          <input type="checkbox" checked={selected.includes(name)} onChange={() => toggle(name)} />
          <span>{name}</span>
        </label>
      ));
  const constants = list(true);
  return (
    <>
      <Input
        compact
        value={filter}
        onChange={(e) => search(e.target.value)}
        aria-label="신호 검색"
        placeholder="신호 검색"
      />
      <div className="ts-list">
        {!matches.length && <span className="type-helper">검색 결과 없음</span>}
        {list(false)}
        {!!constants.length && (
          <details open={filter.trim() ? true : undefined}>
            <summary>고정값 ({constants.length})</summary>
            {constants}
          </details>
        )}
      </div>
    </>
  );
}

function Plots(
  props: Props & { columns: Signal[]; time: Signal; preview: boolean; setAxis: (v: string) => void },
) {
  const { columns, time, preview } = props;
  const signals = columns.filter((c) => c !== time);
  const [collapsed, setCollapsed] = useState(false);
  const [tableCollapsed, setTableCollapsed] = useState(false);
  const [dragging, setDragging] = useState<string>();
  const [target, setTarget] = useState<number>();
  const [groups, setGroups] = useState<string[][]>(() => {
    const varying = signals.filter((c) => c.hi !== c.lo);
    const first = varying.find((c) => columns.indexOf(c) > columns.indexOf(time)) ?? varying[0] ?? signals[0];
    return [first ? [first.name] : []];
  });
  const [active, select] = useState(0);
  const [error, fail] = useState("");
  const area = useRef<HTMLDivElement>(null);
  const metrics = useRef<HTMLSpanElement>(null);
  const table = useRef<HTMLTableSectionElement>(null);
  const caption = useRef<HTMLSpanElement>(null);
  const range = useRef<Bounds>([0, 1]);
  const fixedY = useRef<(Bounds | undefined)[]>([]);
  const [edit, setEdit] = useState<AxisEdit>();
  const cursors = useRef<number[]>([]);
  const tool = useRef(-1);
  const [mode, setMode] = useState(-1);
  const reset = useRef(() => {});
  const names = [...new Set(groups.flat())];
  const color = (name: string) => "var(--id-color-" + palette[names.indexOf(name) % palette.length] + ")";
  const toggle = (name: string, i = active) =>
    setGroups(groups.map((g, j) => (j !== i ? g : g.includes(name) ? g.filter((n) => n !== name) : [...g, name])));
  function finishDrag() {
    setDragging(undefined);
    setTarget(undefined);
  }
  function dropTarget(index: number) {
    return {
      "data-drop": target === index || undefined,
      onDragOver(e: React.DragEvent) {
        if (!dragging) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        if (target !== index) setTarget(index);
      },
      onDragLeave(e: React.DragEvent) {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setTarget((current) => (current === index ? undefined : current));
      },
      onDrop(e: React.DragEvent) {
        if (!dragging) return;
        e.preventDefault();
        e.stopPropagation();
        if (index === groups.length) {
          setGroups([...groups, [dragging]]);
          requestAnimationFrame(() => area.current?.lastElementChild?.scrollIntoView({ block: "nearest" }));
        } else if (!groups[index].includes(dragging)) toggle(dragging, index);
        select(index);
        finishDrag();
      },
    };
  }
  useEffect(() => {
    const lo = time.lo,
      hi = time.hi === lo ? lo + 1 : time.hi;
    range.current = [lo, hi];
    cursors.current = [lo + (hi - lo) * 0.3, lo + (hi - lo) * 0.7];
  }, [time, preview]);
  useEffect(() => {
    const canvases = Array.from(area.current!.querySelectorAll("canvas"));
    const first = canvases[0];
    const [lo, hi] = [time.lo, time.hi === time.lo ? time.lo + 1 : time.hi];
    const styles = getComputedStyle(area.current!);
    const ink = (key: string) => styles.getPropertyValue("--id-color-" + key).trim();
    let version = 0,
      measurement = 0,
      queued = 0,
      measuring = 0,
      disposed = false;
    // Reproject the last frame during gestures. Run one view query at a
    // time, and discard a response as soon as another input changes the range.
    let running = false;
    let width = 0,
      rows: number[][] = [],
      stats: number[] = [];
    let from = 0,
      to = 0,
      bins = 0;
    const x = (t: number) => left + ((t - range.current[0]) * width) / (range.current[1] - range.current[0]);
    const at = (px: number) => range.current[0] + ((px - left) * (range.current[1] - range.current[0])) / width;
    const parameters = () => ({ axis: time.name, signals: names, preview });
    const displayedY: Bounds[] = [];
    function draw() {
      if (width < 1) return;
      const [a, b] = cursors.current;
      const [start, end] = range.current;
      canvases.forEach((canvas, i) => {
        const ctx = canvas.getContext("2d")!;
        const w = canvas.clientWidth,
          h = canvas.clientHeight;
        const dpr = window.devicePixelRatio;
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.font = styles.getPropertyValue("--font-size-xs") + " " + styles.getPropertyValue("--font-family-sans");
        const group = groups[i].map((name) => ({
          name,
          k: 1 + names.indexOf(name) * 9,
          step: columns.find((c) => c.name === name)?.step,
        }));
        let min = Infinity,
          max = -Infinity;
        for (const row of rows)
          for (const { k } of group)
            if (row[k]) {
              min = Math.min(min, row[k + 3]);
              max = Math.max(max, row[k + 4]);
            }
        if (!Number.isFinite(min)) {
          min = 0;
          max = 1;
        }
        if (max === min) {
          min -= 1;
          max += 1;
        }
        const fixed = fixedY.current[i];
        if (fixed) [min, max] = fixed;
        displayedY[i] = [min, max];
        const bottom = h - bottomMargin;
        const y = (v: number) => bottom - ((bottom - 24) * (v - min)) / (max - min);
        ctx.fillStyle = ink("text-muted");
        ctx.strokeStyle = ink("border-subtle");
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.beginPath();
        ctx.fillStyle = ink(fixed ? "interaction" : "text-muted");
        ctx.fillText(fixed ? "Y축 고정" : "Y축 자동", left - 10, 9);
        ctx.fillStyle = ink("text-muted");
        for (const { value, label } of ticks(min, max, Math.max(3, Math.floor((bottom - 24) / 40)))) {
          ctx.fillText(label, left - 10, y(value), left - 16);
          ctx.moveTo(left, y(value));
          ctx.lineTo(left + width, y(value));
        }
        for (const { value, label } of ticks(start, end, Math.max(2, Math.floor(width / 96)))) {
          const p = x(value);
          const half = Math.min(ctx.measureText(label).width / 2, width / 5);
          ctx.textAlign = "center";
          ctx.fillText(label, clamp(p, left + half + 1, left + width - half - 1), h - 12, width * 0.4);
          ctx.moveTo(p, 24);
          ctx.lineTo(p, bottom);
        }
        ctx.stroke();
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, 23, width + 1, bottom - 22);
        ctx.clip();
        for (const { name, k, step } of group) {
          ctx.beginPath();
          ctx.strokeStyle = ink(palette[names.indexOf(name) % palette.length]);
          ctx.lineWidth = 1.35;
          let last = -2,
            prev = 0;
          for (const row of rows) {
            if (!row[k]) continue;
            const p = x(from + ((row[0] + 0.5) * (to - from)) / bins);
            if (p < left - 2 || p > left + width + 2) continue;
            if (last === row[0] - 1) {
              if (step) ctx.lineTo(p, y(prev));
              ctx.lineTo(p, y(row[k + 1]));
            }
            ctx.moveTo(p, y(row[k + 3]));
            ctx.lineTo(p, y(row[k + 4]) - 0.9);
            last = row[0];
            prev = row[k + 2];
            ctx.moveTo(p, y(prev));
          }
          ctx.stroke();
        }
        ctx.restore();
        cursors.current.forEach((value, j) => {
          const p = x(value);
          if (p < left || p > left + width) return;
          ctx.strokeStyle = ink("surface");
          ctx.lineWidth = 3;
          ctx.setLineDash(j ? [5, 3] : []);
          ctx.beginPath();
          ctx.moveTo(p, 19);
          ctx.lineTo(p, bottom);
          ctx.stroke();
          ctx.strokeStyle = ctx.fillStyle = ink("text");
          ctx.lineWidth = 1.25;
          ctx.stroke();
          ctx.textAlign = "center";
          ctx.fillText(j ? "B" : "A", p + (Math.abs(x(a) - x(b)) < 14 ? (j ? 8 : -8) : 0), 10);
        });
        ctx.setLineDash([]);
      });
      // Keep nearby timestamps distinguishable even far from the time origin.
      const distance = Math.abs(b - a);
      const digits = distance
        ? clamp(4 + Math.ceil(Math.log10(Math.max(Math.abs(a), Math.abs(b)) / distance)), 7, 15)
        : 7;
      caption.current!.textContent =
        "A  " + fmt(a, digits) + "     B  " + fmt(b, digits) + "     Δt  " + fmt(b - a);
      // Cursor values are estimates from the nearest endpoint of the
      // occupied pixel. Never substitute them for interval statistics.
      const sample = (t: number, k: number) => {
        if (t < from || t > to) return;
        const index = Math.min(bins - 1, Math.floor(((t - from) * bins) / (to - from)));
        const row = rows.find((r) => r[0] === index);
        if (!row?.[k]) return;
        return Math.abs(row[k + 5] - t) <= Math.abs(row[k + 6] - t) ? row[k + 1] : row[k + 2];
      };
      names.forEach((_, i) => {
        const av = sample(a, 1 + i * 9),
          bv = sample(b, 1 + i * 9);
        const cells = table.current!.rows[i].cells;
        [
          av,
          bv,
          av != null && bv != null ? bv - av : undefined,
          ...[1, 2, 3, 4].map((j) => stats[i * 5 + j]),
        ].forEach((v, j) => {
          cells[j + 1].textContent = fmt(v);
        });
      });
    }
    function measure() {
      const id = ++measurement;
      clearTimeout(measuring);
      stats = [];
      draw();
      if (!names.length) return;
      measuring = window.setTimeout(async () => {
        try {
          const result = await request(
            props,
            { ...parameters(), start: Math.min(...cursors.current), end: Math.max(...cursors.current) },
            true,
          );
          if (id === measurement && result.rows) {
            stats = result.rows[0];
            draw();
          }
        } catch (e) {
          if (id === measurement) fail(String(e));
        }
      }, 140);
    }
    function view() {
      const id = ++version;
      clearTimeout(queued);
      draw();
      if (!names.length || width < 1) return;
      queued = window.setTimeout(async () => {
        if (running) return;
        running = true;
        const [start, end] = range.current;
        const mark = performance.now();
        try {
          const result = await request(props, { ...parameters(), start, end, width });
          if (id !== version || !result.rows) return;
          from = start;
          to = end;
          bins = width;
          rows = result.rows.sort((a, b) => a[0] - b[0]);
          const count = rows.reduce((n, row) => n + names.filter((_, j) => row[1 + j * 9]).length * 4, 0);
          draw();
          fail("");
          metrics.current!.textContent =
            Math.round(performance.now() - mark) + " ms · " + count.toLocaleString() + "점";
        } catch (e) {
          if (id === version) fail(String(e));
        } finally {
          running = false;
          if (!disposed && id !== version) view();
        }
      }, 45);
    }
    function change(start: number, span: number) {
      start = clamp(start, lo, hi - span);
      range.current = [start, start + span];
      view();
    }
    reset.current = () => change(lo, hi - lo);
    const px = (e: MouseEvent) => e.clientX - (e.target as HTMLElement).getBoundingClientRect().left;
    function wheel(e: WheelEvent) {
      e.preventDefault();
      const [s, t] = range.current;
      const anchor = at(clamp(px(e), left, left + width));
      const span = clamp(
        (t - s) * Math.exp(clamp(e.deltaY * 0.002, -2, 2)),
        Math.max((hi - lo) * 1e-10, Math.abs(anchor) * Number.EPSILON * 4),
        hi - lo,
      );
      change(anchor - ((anchor - s) * span) / (t - s), span);
    }
    let drag: { cursor: number; origin: number; start: number; span: number } | undefined;
    function axisAt(e: MouseEvent) {
      const canvas = e.target as HTMLCanvasElement;
      if (e.offsetY >= canvas.clientHeight - bottomMargin) return "x";
      if (px(e) < left) return "y";
    }
    function down(e: PointerEvent) {
      if (axisAt(e)) return;
      const p = px(e);
      const cursor = tool.current >= 0 ? tool.current : cursors.current.findIndex((t) => Math.abs(x(t) - p) <= 8);
      drag = { cursor, origin: p, start: range.current[0], span: range.current[1] - range.current[0] };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      if (cursor >= 0) move(e);
    }
    function move(e: PointerEvent) {
      const p = px(e);
      (e.target as HTMLElement).style.cursor =
        !drag && axisAt(e)
          ? "pointer"
          : tool.current >= 0
            ? "crosshair"
            : cursors.current.some((t) => Math.abs(x(t) - p) <= 8)
              ? "ew-resize"
              : drag
                ? "grabbing"
                : "grab";
      if (!drag) return;
      if (drag.cursor < 0) change(drag.start - ((p - drag.origin) * drag.span) / width, drag.span);
      else {
        cursors.current[drag.cursor] = clamp(at(p), lo, hi);
        measure();
      }
    }
    function up() {
      drag = undefined;
      tool.current = -1;
      setMode(-1);
    }
    for (const c of canvases) {
      c.addEventListener("wheel", wheel, { passive: false });
      c.onpointerdown = down;
      c.onpointermove = move;
      c.onlostpointercapture = up;
      c.ondblclick = (e) => {
        const axis = axisAt(e);
        if (!axis) return reset.current();
        const i = canvases.indexOf(c);
        if (axis === "x") {
          setEdit({
            bounds: range.current,
            apply: (bounds) => {
              if (bounds) {
                range.current = bounds;
                view();
              }
            },
          });
        } else {
          setEdit({
            graph: i,
            bounds: displayedY[i],
            apply: (bounds) => {
              fixedY.current[i] = bounds;
              draw();
            },
          });
        }
      };
    }
    const resize = new ResizeObserver(() => {
      width = first.clientWidth - left - right;
      view();
    });
    canvases.forEach((c) => resize.observe(c));
    const theme = new MutationObserver(() => {
      if (!disposed) draw();
    });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-accent"] });
    metrics.current!.textContent = "";
    measure();
    return () => {
      disposed = true;
      version++;
      measurement++;
      theme.disconnect();
      resize.disconnect();
      clearTimeout(queued);
      clearTimeout(measuring);
      for (const c of canvases) {
        c.removeEventListener("wheel", wheel);
        c.onpointerdown = c.onpointermove = c.onlostpointercapture = c.ondblclick = null;
      }
    };
  }, [groups, columns, time, preview]);
  return (
    <>
      {edit && <AxisDialog edit={edit} close={() => setEdit(undefined)} />}
      <div className="ts-row ts-controls">
        <Button variant="ghost" size="sm" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          {collapsed ? "신호 목록 펼치기" : "신호 목록 접기"}
        </Button>
        <label>
          시간축{" "}
          <select value={time.name} onChange={(e) => props.setAxis(e.target.value)}>
            {columns.map((c) => (
              <option key={c.name}>{c.name}</option>
            ))}
          </select>
        </label>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            select(groups.length);
            setGroups([...groups, []]);
          }}
        >
          <Plus />
          그래프 추가
        </Button>
        <Button variant="ghost" size="sm" onClick={() => reset.current()}>
          <Maximize2 />
          전체 보기
        </Button>
        {["A", "B"].map((label, i) => (
          <Button
            key={label}
            variant={mode === i ? "default" : "outline"}
            size="sm"
            onClick={() => {
              tool.current = mode === i ? -1 : i;
              setMode(tool.current);
            }}
          >
            커서 {label}
          </Button>
        ))}
        <span ref={metrics} className="ts-ms type-helper" />
      </div>
      {error && <div role="alert">{error}</div>}
      <div className="ts-main">
        <aside hidden={collapsed}>
          <div className="type-item-name">그래프 {active + 1}에 추가</div>
          <SignalList
            signals={signals}
            selected={groups[active]}
            toggle={toggle}
            drag={(name) => (name ? setDragging(name) : finishDrag())}
          />
        </aside>
        <div className="ts-plots">
          <div ref={area} className="ts-charts">
            {groups.map((g, i) => (
              <section key={i} {...dropTarget(i)} onPointerDown={() => select(i)}>
                <div className="ts-row">
                  <Button size="sm" variant={active === i ? "default" : "ghost"} onClick={() => select(i)}>
                    그래프 {i + 1}
                  </Button>
                  <Popover>
                    <Primitive.Trigger
                      render={<Button size="icon-sm" variant="ghost" aria-label={`그래프 ${i + 1} 신호 선택`} />}
                    >
                      <Plus />
                    </Primitive.Trigger>
                    <PopoverContent align="start" className="ts-picker" aria-label={`그래프 ${i + 1} 신호 선택`}>
                      <div className="type-item-name">그래프 {i + 1} 신호 선택</div>
                      <SignalList signals={signals} selected={g} toggle={(name) => toggle(name, i)} />
                    </PopoverContent>
                  </Popover>
                  <div className="ts-tags">
                    {g.map((n) => (
                      <Button
                        key={n}
                        size="sm"
                        variant="ghost"
                        style={{ color: color(n) }}
                        title={n + " 빼기"}
                        onClick={() => toggle(n, i)}
                      >
                        {n}
                        <X />
                      </Button>
                    ))}
                  </div>
                  <Button
                    disabled={groups.length === 1}
                    size="icon-sm"
                    variant="ghost"
                    aria-label="그래프 삭제"
                    onClick={() => {
                      fixedY.current.splice(i, 1);
                      setGroups(groups.filter((_, j) => i !== j));
                      select(0);
                    }}
                  >
                    <X />
                  </Button>
                </div>
                <canvas aria-label={"그래프 " + (i + 1)} />
              </section>
            ))}
          </div>
          {dragging && (
            <div className="ts-new-plot type-item-name" {...dropTarget(groups.length)}>
              <Plus size={16} />새 그래프에 추가
            </div>
          )}
        </div>
      </div>
      <div className="ts-row">
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={!tableCollapsed}
          onClick={() => setTableCollapsed(!tableCollapsed)}
        >
          {tableCollapsed ? <PanelBottomOpen /> : <PanelBottomClose />}
          {tableCollapsed ? "구간 측정 펼치기" : "구간 측정 접기"}
        </Button>
        <span ref={caption} />
      </div>
      <div className="ts-table" hidden={tableCollapsed}>
        <table>
          <thead>
            <tr>
              {["신호", "A ≈", "B ≈", "B − A ≈", "평균", "RMS", "최소", "최대"].map((s, i) => (
                <th key={s} title={i > 0 && i < 4 ? "픽셀 열의 처음과 마지막 중 가까운 값" : undefined}>
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={table}>
            {names.map((n) => (
              <tr key={n}>
                <td style={{ color: color(n) }}>{n}</td>
                {Array.from({ length: 7 }, (_, i) => (
                  <td key={i} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

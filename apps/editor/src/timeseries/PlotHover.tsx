import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { i18n } from "../i18n.ts";
import type { Point } from "./api.ts";
import { valueAt } from "./draw.ts";
import { LineSample } from "./Controls.tsx";
import { NameText } from "./NameText.tsx";
import { unitSlot, Value, valueNameSlot, type ValueNames } from "./Value.tsx";
import { at, bottom, left, right, top, type Range } from "./geometry.ts";

type Props = {
  children: ReactNode;
  graphs: { names: string[] }[];
  series: Map<string, Point[]>;
  label(name: string): string;
  steps: Set<string>;
  units: Map<string, string>;
  valueNames: ValueNames;
  colors: Map<string, string>;
  dashes: Map<string, number>;
  range: Range;
  digits: number;
  pending: boolean;
};

type Pointer = { index: number; x: number; y: number; fraction: number; height: number; offset: number };

// The charts are stable children during pointer motion. Only the readout renders again.
export function PlotHover({ children, graphs, series, colors, dashes, label, steps, units, valueNames, range, digits, pending }: Props) {
  const [pointer, setPointer] = useState<Pointer>();
  const plots = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  function clear() {
    setPointer(undefined);
  }
  function track(event: React.PointerEvent) {
    const canvas = event.target;
    if (event.buttons || !(canvas instanceof HTMLCanvasElement)) return clear();
    const { offsetX: x, offsetY: y } = event.nativeEvent;
    if (x < left || x > canvas.clientWidth - right || y < top || y >= canvas.clientHeight - bottom) return clear();
    const panel = event.currentTarget;
    setPointer({
      index: Array.from(panel.querySelectorAll("canvas")).indexOf(canvas),
      x, y, fraction: (x - left) / (canvas.clientWidth - left - right),
      height: canvas.clientHeight,
      offset: canvas.getBoundingClientRect().top - panel.getBoundingClientRect().top,
    });
  }
  const active = pointer && !pending ? pointer : undefined;
  const names = active && graphs[active.index]?.names;
  const shown = names?.slice(0, 12) ?? [];
  const slot = unitSlot(shown, units);
  const cursorName = valueNameSlot(shown, valueNames);
  const time = active && at(active.fraction, range);
  useLayoutEffect(() => {
    const panel = plots.current!;
    const el = box.current;
    if (!el || !active) return;
    const y = active.offset + active.y;
    const gap = 12;
    const x = active.x;
    const width = panel.clientWidth;
    const side = Math.max(x, width - x) - gap;
    el.style.maxWidth = (cursorName ? Math.min(width, Math.max(side, 320)) : side) + "px";
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    el.style.left = (x + gap + w <= width ? x + gap : Math.max(0, x - gap - w)) + "px";
    const below = active.y + gap + h <= active.height && y + gap + h <= panel.clientHeight;
    el.style.top = Math.max(0, Math.min(panel.clientHeight - h, below ? y + gap : y - gap - h)) + "px";
  });
  return (
    <div
      ref={plots}
      className="series-plots"
      style={names && active ? { "--series-x": active.x + "px", "--series-guide-display": "block" } as CSSProperties : undefined}
      onPointerMove={track}
      onPointerDown={clear}
      onPointerUp={track}
      onPointerOut={clear}
      onPointerCancel={clear}
      onScrollCapture={clear}
    >
      {children}
      {names && time !== undefined && (
        <div ref={box} className="series-readout" aria-hidden="true">
          <div className="type-item-name">{i18n.t("Time")} {Number(time.toPrecision(digits))}</div>
          {shown.map(name => {
            const value = valueAt(series.get(name) ?? [], time, steps.has(name));
            return (
              <div key={name}>
                <LineSample token={colors.get(name)!} dash={dashes.get(name)!} />
                <NameText>{label(name)}</NameText>
                <span>{value !== undefined && "≈ "}<Value value={value} unit={units.get(name)} slot={slot} valueName={cursorName?.(name, value)} /></span>
              </div>
            );
          })}
          {names.length > 12 && <div>{i18n.t("{{n}} more signals", { n: names.length - 12 })}</div>}
        </div>
      )}
    </div>
  );
}

import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { axis as axisHeight, bottom, left, right, span, top, at, fraction, viewport, zoomed, type Range } from "./geometry.ts";
import { draw, drawTimes, handle, handlePlaces, type PlotLine } from "./draw.ts";
import type { Emphasis } from "./emphasis.ts";
import { ContextMenu, type ContextMenuAction } from "../components/ui/context-menu.tsx";

type PlotProps = {
  label: string;
  range: Range;
  full: Range;
  y: Range;
  actions: ContextMenuAction[];
  cursors: Range;
  tool?: number;
  lines: PlotLine[];
  unit?: string;
  emphasis: Emphasis;
  resize(width: number): void;
  zoom(x?: Range): void;
  zoomY(y: Range): void;
  move(cursors: Range): void;
  edit(y?: Range): void;
  activate(): void;
};

/** Paints a canvas again when its size or the theme changes. The wheel handler gets the pointer's place between the margins. */
function useCanvas(paint: (canvas: HTMLCanvasElement) => void, wheel: (event: WheelEvent, p: number, factor: number) => void) {
  const ref = useRef<HTMLCanvasElement>(null);
  const repaint = useRef(() => {});
  useLayoutEffect(() => {
    const canvas = ref.current!;
    const render = () => repaint.current();
    const size = new ResizeObserver(render);
    size.observe(canvas);
    const theme = new MutationObserver(render);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-accent", "class"],
    });
    return () => {
      size.disconnect();
      theme.disconnect();
    };
  }, []);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    repaint.current = () => paint(canvas);
    paint(canvas);
    function turn(event: WheelEvent) {
      event.preventDefault();
      const p = (event.clientX - canvas.getBoundingClientRect().left - left) / (canvas.clientWidth - left - right);
      const delta = event.deltaY || (event.shiftKey && event.deltaX);
      if (p >= 0 && p <= 1 && delta) wheel(event, p, delta > 0 ? 1.25 : 0.8);
    }
    canvas.addEventListener("wheel", turn, { passive: false });
    return () => canvas.removeEventListener("wheel", turn);
  });
  return ref;
}

/** The time labels under the lowest graph. They stay in sight while longer graphs scroll. */
export function TimeAxis({ range, full, zoom, edit }: Pick<PlotProps, "range" | "full" | "zoom" | "edit">) {
  const ref = useCanvas(canvas => drawTimes(canvas, range), (_, p, factor) => zoom(zoomed(p, factor, range, full)));
  return (
    <div className="series-axis" style={{ height: axisHeight }}>
      <canvas ref={ref} aria-hidden="true" onDoubleClick={() => edit()} />
    </div>
  );
}

export function Plot(props: PlotProps) {
  const drag = useRef<{ start: number; range: Range; cursor: number; offset: number } | undefined>(undefined);
  const { range, full, cursors, lines, resize, zoom } = props;
  const { y, unit, emphasis } = props;
  const emphasized = useSyncExternalStore(emphasis.subscribe, emphasis.get);
  const zoomX = (p: number, factor: number) => zoom(zoomed(p, factor, range, full));
  const ref = useCanvas(canvas => {
    const width = canvas.clientWidth - left - right;
    if (width <= 0) return;
    resize(Math.min(65536, Math.round(width * devicePixelRatio)));
    draw(canvas, range, y, cursors, lines, unit, emphasized);
  }, (event, p, factor) => {
    if (!event.shiftKey) return zoomX(p, factor);
    const canvas = ref.current!;
    const height = canvas.clientHeight - top - bottom;
    const q = 1 - (event.clientY - canvas.getBoundingClientRect().top - top) / height;
    if (q < 0 || q > 1) return;
    const anchor = at(q, y);
    const length = span(y) * factor;
    const low = anchor - q * length;
    const high = anchor + (1 - q) * length;
    if (high > low && Number.isFinite(high - low)) props.zoomY([low, high]);
  });
  function axis(x: number, y: number) {
    const canvas = ref.current!;
    if (y >= canvas.clientHeight - bottom) return "x";
    if (x < left) return "y";
    if (y < top || x > canvas.clientWidth - right) return "margin";
  }
  function cursor(x: number) {
    if (props.tool !== undefined) return props.tool;
    const width = ref.current!.clientWidth - left - right;
    const [a, b] = cursors.map((t) =>
      t < range[0] || t > range[1] ? Infinity : Math.abs(left + fraction(t, range) * width - x),
    );
    if (Math.min(a, b) > 8) return -1;
    return a <= b ? 0 : 1;
  }
  /** The handle at a point and how far the point is from its cursor. */
  function grip(x: number, y: number) {
    if (y >= top) return;
    const width = ref.current!.clientWidth - left - right;
    const [a, b] = handlePlaces(cursors, range, width).map(place => place === undefined ? Infinity : Math.abs(place - x));
    if (Math.min(a, b) > handle / 2 + 1) return;
    const index = a <= b ? 0 : 1;
    return { cursor: index, offset: x - left - fraction(cursors[index], range) * width };
  }
  function move(x: number) {
    const action = drag.current;
    if (!action) return;
    const width = ref.current!.clientWidth - left - right;
    if (action.cursor < 0) {
      const length = span(action.range);
      zoom(viewport(action.range[0] - ((x - action.start) * length) / width, length, full, action.range));
    } else {
      const next: Range = [...cursors];
      next[action.cursor] = at((x - action.offset - left) / width, range);
      props.move(next);
    }
  }
  return (
    <div className="series-plot">
      <ContextMenu actions={props.actions} trigger={<canvas
        ref={ref}
        aria-label={props.label}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
          if (event.key === "Home") zoom();
          else if (event.key === "+") zoomX(0.5, 0.8);
          else if (event.key === "-" || event.key === "−") zoomX(0.5, 1.25);
          else return;
          event.preventDefault();
        }}
        onPointerDown={(event) => {
          const { offsetX: x, offsetY: y } = event.nativeEvent;
          const held = grip(x, y);
          if (event.button !== 0 || (!held && axis(x, y))) return;
          props.activate();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { start: x, range, ...(held ?? { cursor: cursor(x), offset: 0 }) };
          if (!held && drag.current.cursor >= 0) move(x);
        }}
        onPointerMove={(event) => {
          const { offsetX: x, offsetY: y } = event.nativeEvent;
          event.currentTarget.style.cursor = drag.current
            ? "grabbing"
            : grip(x, y)
              ? "ew-resize"
              : axis(x, y)
                ? "pointer"
                : cursor(x) >= 0
                  ? "ew-resize"
                  : "grab";
          move(x);
        }}
        onLostPointerCapture={() => {
          drag.current = undefined;
        }}
        onDoubleClick={(event) => {
          const area = axis(event.nativeEvent.offsetX, event.nativeEvent.offsetY);
          if (area === "x") props.edit();
          else if (area === "y") props.edit(y);
          else if (!area) zoom();
        }}
      />} />
      <span aria-hidden="true" className="series-guide" style={{ top, bottom }} />
    </div>
  );
}

import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { bottom, left, right, span, top, at, fraction, viewport, type Range } from "./geometry.ts";
import { draw, type PlotLine } from "./draw.ts";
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

export function Plot(props: PlotProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ start: number; range: Range; cursor: number } | undefined>(undefined);
  const { range, full, cursors, lines, resize, zoom } = props;
  const { y, unit, emphasis } = props;
  const emphasized = useSyncExternalStore(emphasis.subscribe, emphasis.get);
  function zoomX(p: number, factor: number) {
    const length = span(range) * factor;
    zoom(viewport(at(p, range) - p * length, length, full, range));
  }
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
    const paint = () => {
      const width = canvas.clientWidth - left - right;
      if (width <= 0) return;
      resize(Math.min(65536, Math.round(width * devicePixelRatio)));
      draw(canvas, range, y, cursors, lines, unit, emphasized);
    };
    repaint.current = paint;
    paint();
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const p = (event.clientX - canvas.getBoundingClientRect().left - left) / (canvas.clientWidth - left - right);
      if (p < 0 || p > 1) return;
      const delta = event.deltaY || (event.shiftKey && event.deltaX);
      if (!delta) return;
      const factor = delta > 0 ? 1.25 : 0.8;
      if (!event.shiftKey) return zoomX(p, factor);
      const height = canvas.clientHeight - top - bottom;
      const q = 1 - (event.clientY - canvas.getBoundingClientRect().top - top) / height;
      if (q < 0 || q > 1) return;
      const anchor = at(q, y);
      const length = span(y) * factor;
      const low = anchor - q * length;
      const high = anchor + (1 - q) * length;
      if (high > low && Number.isFinite(high - low)) props.zoomY([low, high]);
    }
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", wheel);
    };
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
  function move(x: number) {
    const action = drag.current;
    if (!action) return;
    const width = ref.current!.clientWidth - left - right;
    if (action.cursor < 0) {
      const length = span(action.range);
      zoom(viewport(action.range[0] - ((x - action.start) * length) / width, length, full, action.range));
    } else {
      const next: Range = [...cursors];
      next[action.cursor] = at((x - left) / width, range);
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
          if (event.button !== 0 || axis(x, y)) return;
          props.activate();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { start: x, range, cursor: cursor(x) };
          if (drag.current.cursor >= 0) move(x);
        }}
        onPointerMove={(event) => {
          const { offsetX: x, offsetY: y } = event.nativeEvent;
          event.currentTarget.style.cursor = drag.current
            ? "grabbing"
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

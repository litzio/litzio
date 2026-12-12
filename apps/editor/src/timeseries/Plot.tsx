import { useLayoutEffect, useRef } from "react";
import { bottom, left, right, span, top, at, fraction, viewport, type Range } from "./geometry.ts";
import { draw, limits } from "./draw.ts";
import type { Point } from "./api.ts";

type PlotProps = {
  label: string;
  range: Range;
  full: Range;
  fixed?: Range;
  cursors: Range;
  tool?: number;
  lines: { points: Point[]; token: string }[];
  resize(width: number): void;
  zoom(x?: Range): void;
  move(cursors: Range): void;
  edit(y?: Range): void;
  activate(): void;
};

export function Plot(props: PlotProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ start: number; range: Range; cursor: number } | undefined>(undefined);
  const { range, full, cursors, lines, resize, zoom } = props;
  const y = props.fixed ?? limits(lines.map((line) => line.points));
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
      draw(canvas, range, y, cursors, lines);
    };
    repaint.current = paint;
    paint();
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const p = (event.clientX - canvas.getBoundingClientRect().left - left) / (canvas.clientWidth - left - right);
      if (p < 0 || p > 1) return;
      const length = span(range) * (event.deltaY > 0 ? 1.25 : 0.8);
      zoom(viewport(at(p, range) - p * length, length, full, range));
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
    return (
      props.tool ??
      cursors.findIndex((t) => Math.abs(left + fraction(t, range) * (ref.current!.clientWidth - left - right) - x) <= 8)
    );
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
    <canvas
      ref={ref}
      aria-label={props.label}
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
    />
  );
}

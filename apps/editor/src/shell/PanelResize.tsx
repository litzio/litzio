import { useLayoutEffect, useRef, useState } from "react";

/** The pointer-captured separator shared by shell panels and editor groups. */
export function PanelResize({ label, side = "right", min = 340, max = 560, width: controlledWidth, className = "", preview = false, onReset, onWidth }: {
  label: string; side?: "left" | "right"; min?: number; max?: number; width?: number; className?: string; preview?: boolean; onReset?(): void; onWidth(value: number): void;
}) {
  const drag = useRef({ x: 0, width: 0 });
  const handle = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number>();
  const measureParent = controlledWidth === undefined;
  useLayoutEffect(() => {
    if (!measureParent) return;
    const panel = handle.current!.parentElement!;
    const observer = new ResizeObserver(() => setWidth(panel.getBoundingClientRect().width));
    observer.observe(panel);
    return () => observer.disconnect();
  }, [measureParent]);
  const currentWidth = (handle: HTMLDivElement) => controlledWidth ?? handle.parentElement!.getBoundingClientRect().width;
  const clamp = (value: number) => Math.max(min, Math.min(max, value));
  const direction = side === "left" ? 1 : -1;
  const pointerWidth = (x: number) => clamp(drag.current.width + (x - drag.current.x) * direction);
  return <div ref={handle} className={`panel-resize panel-resize--${side} ${className}`} role="separator" aria-label={label}
    aria-orientation="vertical" aria-valuemin={min} aria-valuemax={max} aria-valuenow={controlledWidth ?? width} tabIndex={0}
    onDoubleClick={onReset}
    onKeyDown={event => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 20 : -20;
      onWidth(clamp(currentWidth(event.currentTarget) + step * direction));
    }}
    onPointerDown={event => { if (event.button === 0) { event.preventDefault(); drag.current = { x: event.clientX, width: currentWidth(event.currentTarget) }; event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId); } }}
    onPointerMove={event => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const width = pointerWidth(event.clientX);
      if (preview) {
        // Move only the handle while dragging. The content keeps its committed width.
        event.currentTarget.style.translate = `${(width - currentWidth(event.currentTarget)) * direction}px`;
      } else onWidth(width);
    }}
    onPointerUp={event => {
      if (!preview || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      event.currentTarget.style.translate = "";
      if (event.clientX !== drag.current.x) onWidth(pointerWidth(event.clientX));
    }}
    onLostPointerCapture={preview ? event => { event.currentTarget.style.translate = ""; } : undefined} />;
}

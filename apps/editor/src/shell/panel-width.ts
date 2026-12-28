import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { brand } from "../../../../brand.ts";

export function usePanelWidth(kind: "sidebar" | "document-panel", persist = true) {
  return useRememberedSize(`${kind}Width`, Infinity, persist);
}

export function useRememberedSize(name: string, max = Infinity, persist = true) {
  const key = `${brand.storagePrefix}.${name}`;
  const [width, setWidth] = useState<number | undefined>(() => {
    try { const value = Number(localStorage.getItem(key)); return Number.isFinite(value) && value > 0 && value <= max ? value : undefined; }
    catch { return undefined; }
  });
  const remember = (value: number | undefined) => {
    setWidth(value);
    if (!persist) return;
    try {
      if (value === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, String(value));
    } catch { /* Live width remains usable. */ }
  };
  return [width, remember] as const;
}

function panelWidthBounds(element: Element, kind: "sidebar" | "document-panel") {
  const style = getComputedStyle(element);
  const min = parseFloat(style.getPropertyValue(`--layout-${kind}-min-width`));
  const max = parseFloat(style.getPropertyValue(kind === "sidebar" ? "--sidebar-resize-max" : "--layout-document-panel-max-width"));
  return { min, max };
}

export function usePanelWidthBounds(kind: "sidebar" | "document-panel", panel?: RefObject<HTMLElement | null>) {
  const [bounds, setBounds] = useState<{ min: number; max: number }>();
  const update = useCallback(() => {
    const element = panel ? panel.current : document.documentElement;
    if (!element) return;
    const next = panelWidthBounds(element, kind);
    setBounds(previous => previous?.min === next.min && previous.max === next.max ? previous : next);
  }, [kind, panel]);
  // Docking or resizing a neighboring panel can change the Sidebar ceiling without a window resize.
  useLayoutEffect(() => {
    if (panel) update();
  });
  useEffect(() => {
    if (!panel) update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [panel, update]);
  return bounds;
}

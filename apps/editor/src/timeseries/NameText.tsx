import { useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { shortenName } from "./names.ts";

const shown = new Set<HTMLElement>();
const ellipses = new Map<string, number>();
let context: CanvasRenderingContext2D | undefined;

function ellipsisWidth({ fontWeight, fontSize, fontFamily }: CSSStyleDeclaration) {
  const font = [fontWeight, fontSize, fontFamily].join(" ");
  let width = ellipses.get(font);
  if (width === undefined) {
    context ??= document.createElement("canvas").getContext("2d")!;
    context.font = font;
    ellipses.set(font, width = context.measureText("…").width);
  }
  return width;
}

// Hundreds of names share one observer. All of them are measured before any is changed,
// so a long list is laid out once.
function fit(places: { el: HTMLElement; width: number }[]) {
  const range = document.createRange();
  const results = places.map(({ el, width }) => {
    const text = el.firstElementChild!.firstChild;
    if (!text || !width) return;
    const name = text.nodeValue!;
    // An opening popover is still scaled down, which the given width does not include.
    const scale = el.getBoundingClientRect().width / width;
    const short = shortenName(name, width + 0.5, ellipsisWidth(getComputedStyle(el)), (from, to) => {
      range.setStart(text, from);
      range.setEnd(text, to);
      return range.getBoundingClientRect().width / scale;
    });
    return short === name ? undefined : short;
  });
  places.forEach(({ el }, i) => {
    const short = results[i];
    if (short === undefined) delete el.dataset.short;
    else el.dataset.short = short;
  });
}

let observer: ResizeObserver | undefined;
function watch(el: HTMLElement) {
  if (!observer) {
    observer = new ResizeObserver(entries => fit(entries.map(entry => ({ el: entry.target as HTMLElement, width: entry.contentRect.width }))));
    document.fonts.addEventListener("loadingdone", () => {
      ellipses.clear();
      fit([...shown].map(el => ({ el, width: el.getBoundingClientRect().width })));
    });
  }
  shown.add(el);
  observer.observe(el);
  return () => {
    shown.delete(el);
    observer!.unobserve(el);
  };
}

/**
 * A name whose middle is cut out when its place is narrow. The full name stays in the page to keep
 * its width and to be read or found, and the short one is drawn over it.
 */
export function NameText({ children, className }: { children: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => watch(ref.current!), [children]);
  return <span ref={ref} className={cn("series-name", className)}><span>{children}</span></span>;
}

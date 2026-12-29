import { ScrollArea } from "@base-ui/react/scroll-area";
import type { ReactElement, ReactNode } from "react";

/** Base UI skips data-scrolling for scrollTo (including PageDown from the shell).
 * Follow actual viewport movement with the same 500ms idle interval for every input. */
export function observeScrollActivity(viewport: HTMLElement | null) {
  const root = viewport?.closest(".document-scroll-frame, .panel-scroll");
  if (!viewport || !root) return;
  let idle: number | undefined;
  const rest = () => root.removeAttribute("data-scroll-active");
  const scroll = () => {
    root.toggleAttribute("data-scroll-active", true);
    window.clearTimeout(idle);
    idle = window.setTimeout(rest, 500);
  };
  viewport.addEventListener("scroll", scroll);
  return () => {
    viewport.removeEventListener("scroll", scroll);
    window.clearTimeout(idle);
    rest();
  };
}

/** A vertical overlay. Base UI owns thumb measurement and native viewport interaction. */
export function Scrollbar({ inset }: { inset?: string }) {
  return <ScrollArea.Scrollbar className="scrollbar" style={{ insetInlineEnd: inset, bottom: 0 }}>
    <ScrollArea.Thumb className="scrollbar-thumb" />
  </ScrollArea.Scrollbar>;
}

/** Render the existing scroll owner, keeping its ref, name, keyboard handling and native tab order. */
export function PanelScroll({ viewport, children }: { viewport: ReactElement; children: ReactNode }) {
  // Keep li rows in a valid list. Only the viewport and its rows have accessibility roles.
  const list = viewport.type === "ul" ? <ul role="none" /> : viewport.type === "ol" ? <ol role="none" /> : undefined;
  const content = <ScrollArea.Content className="panel-scroll-content" render={list} style={{ minWidth: 0 }}>
    {children}
  </ScrollArea.Content>;
  return <ScrollArea.Root className="panel-scroll">
    <ScrollArea.Viewport ref={observeScrollActivity} render={viewport} role={undefined} tabIndex={undefined} style={{ overflow: undefined }}>
      {list ? <li role="none">{content}</li> : content}
    </ScrollArea.Viewport>
    <Scrollbar />
  </ScrollArea.Root>;
}

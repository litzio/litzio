import { ScrollArea } from "@base-ui/react/scroll-area";
import { observeScrollActivity, Scrollbar } from "./components/ui/scrollbar.tsx";
import type { ComponentPropsWithoutRef } from "react";

/** The viewport remains the tab's native scroll owner for ProseMirror and shell consumers. */
export function DocumentScroll({ children, className = "", hidden, inert, style, onFocusCapture, onPointerDownCapture, ...props }: ComponentPropsWithoutRef<"div">) {
  const groupIndex = (props as Record<string, unknown>)["data-group-index"] as number | undefined;
  return <ScrollArea.Root className="document-scroll-frame" data-group-index={groupIndex} hidden={hidden} inert={inert} style={{ ...style, position: "fixed" }}
    onFocusCapture={onFocusCapture} onPointerDownCapture={onPointerDownCapture}>
    {/* What a panel slide moves; the scroll bar and the find bar keep their place in the frame. */}
    <div className="document-scroll-slide">
      <ScrollArea.Viewport {...props} ref={observeScrollActivity} hidden={hidden} inert={inert} style={style} className={`document-scroll ${className}`}>
        <ScrollArea.Content className="document-scroll-content" style={{ minWidth: 0 }}>{children}</ScrollArea.Content>
      </ScrollArea.Viewport>
    </div>
    <Scrollbar inset="var(--document-scrollbar-inset, var(--shell-panel))" />
  </ScrollArea.Root>;
}

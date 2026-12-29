import { ScrollArea } from "@base-ui/react/scroll-area";

/** A vertical overlay. Base UI owns thumb measurement and native viewport interaction. */
export function Scrollbar({ inset }: { inset?: string }) {
  return <ScrollArea.Scrollbar className="scrollbar" style={{ insetInlineEnd: inset, bottom: 0 }}>
    <ScrollArea.Thumb className="scrollbar-thumb" />
  </ScrollArea.Scrollbar>;
}

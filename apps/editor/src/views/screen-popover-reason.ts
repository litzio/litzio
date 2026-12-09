import type { Popover } from "@base-ui/react/popover";
import type { ScreenPopoverCloseReason } from "@litzio/plugin-sdk";

export function screenPopoverReason(open: boolean, reason: Popover.Root.ChangeEventReason): ScreenPopoverCloseReason {
  if (open) return "other";
  switch (reason) {
    case "escape-key": return "escape";
    case "outside-press": return "outside";
    case "focus-out": return "focus";
    default: return "other";
  }
}

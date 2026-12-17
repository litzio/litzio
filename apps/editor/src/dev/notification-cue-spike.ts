// SPIKE (activity-bar-notification-visibility): development-only URL switches. Without `cue` nothing changes.
//   ?cue=now|a|b|ab          which draft styles the three indicators
//   &signal=orange|blue|coral signal color used by b and ab
//   &bell=info|warning|error  &update=1  &assistant=working|completed|attention   forced example states
import type { Notification } from "../components/ui/notification-center.tsx";

const query = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
const on = import.meta.env?.DEV && query.has("cue");

export const CUE_ITEMS: Record<"none" | Notification["severity"], (Notification & { source: string })[]> = {
  none: [],
  info: [{ id: "info-1", source: "spike", severity: "info", message: "새 버전이 있는 플러그인이 1개 있습니다" }],
  warning: [1, 2].map(n => ({ id: `warning-${n}`, source: "spike", severity: "warning", autoExpand: false, message: `확인할 경고 ${n}` })),
  error: [{ id: "error-1", source: "spike", severity: "error", autoExpand: false, message: "작업을 마치지 못했습니다" }],
};

export const forcedCue = on ? {
  items: CUE_ITEMS[(query.get("bell") ?? "none") as keyof typeof CUE_ITEMS],
  update: query.has("update") ? "9.9.9" : undefined,
  assistant: (query.get("assistant") ?? undefined) as "working" | "completed" | "attention" | undefined,
} : undefined;

if (on) {
  document.documentElement.dataset.cue = query.get("cue")!;
  document.documentElement.dataset.signal = query.get("signal") ?? "orange";
}

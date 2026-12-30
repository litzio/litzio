import type { Ref } from "react";
import { CaseSensitive, ChevronDown, ChevronUp, X } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { i18n } from "../i18n.ts";
import { FIND_NEXT_SHORTCUT, FIND_PREVIOUS_SHORTCUT } from "../shortcuts.ts";

/** The find field, count and buttons. The owner searches, and handles Escape and F3. `current` starts at 1. */
export function FindControls({ input, label, text, found, caseSensitive, disabled = false, onText, onCaseSensitive, onMove, onClose }: {
  input: Ref<HTMLInputElement>; label: string; text: string; found?: { current: number; total: number };
  caseSensitive: boolean; disabled?: boolean;
  onText(text: string): void; onCaseSensitive(value: boolean): void; onMove(direction: 1 | -1): void; onClose(): void;
}) {
  const none = text !== "" && found?.total === 0;
  const position = found?.total ? `${found.current || "–"} / ${found.total}` : none ? "0" : "";
  return <>
    <Input ref={input} className="document-find-input h-[var(--size-control-compact)]" value={text} aria-label={label} placeholder={i18n.t("Find")}
      aria-invalid={none || undefined} readOnly={disabled} spellCheck={false} data-testid="document-find-input"
      onChange={event => onText(event.target.value)}
      onKeyDown={event => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        onMove(event.shiftKey ? -1 : 1);
      }} />
    <span className="document-find-count type-helper" aria-live="polite" data-none={none || undefined} data-testid="document-find-count">
      {position}{none ? <span className="sr-only"> {i18n.t("No results")}</span> : null}
    </span>
    <Button type="button" variant="ghost" size="icon-sm" aria-pressed={caseSensitive} disabled={disabled} data-testid="document-find-case"
      aria-label={i18n.t("Match case")} title={i18n.t("Match case")}
      onClick={() => onCaseSensitive(!caseSensitive)}>
      <CaseSensitive aria-hidden="true" />
    </Button>
    <Button type="button" variant="ghost" size="icon-sm" disabled={disabled || !found?.total} data-testid="document-find-previous"
      aria-label={i18n.t("Previous match")} title={`${i18n.t("Previous match")} (Shift+Enter, ${FIND_PREVIOUS_SHORTCUT.label})`}
      onClick={() => onMove(-1)}>
      <ChevronUp aria-hidden="true" />
    </Button>
    <Button type="button" variant="ghost" size="icon-sm" disabled={disabled || !found?.total} data-testid="document-find-next"
      aria-label={i18n.t("Next match")} title={`${i18n.t("Next match")} (Enter, ${FIND_NEXT_SHORTCUT.label})`}
      onClick={() => onMove(1)}>
      <ChevronDown aria-hidden="true" />
    </Button>
    <Button type="button" variant="ghost" size="icon-sm" data-testid="document-find-close"
      aria-label={i18n.t("Close")} title={`${i18n.t("Close")} (Esc)`} onClick={onClose}>
      <X aria-hidden="true" />
    </Button>
  </>;
}

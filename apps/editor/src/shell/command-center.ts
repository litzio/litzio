import type { LucideIcon } from "lucide-react";
import { hangulJamo, searchJamo } from "../qwerty-hangul.ts";
import type { ConversationState } from "./useAssistantConversationList.ts";

/** A view of existing shell actions, rebuilt from the current tab and operation state. */
export type CommandCenterItem = {
  id: string;
  label: string;
  keywords?: string[];
  detail?: string;
  shortcut?: string;
  ariaShortcut?: string;
  disabled?: boolean;
  /** A command opening another surface owns its focus after the center has closed. */
  takesFocus?: boolean;
  run(): void;
} & ({ kind: "tab" | "document" | "file" | "command" | "web"; icon: LucideIcon }
  | { kind: "conversation"; state: ConversationState | undefined });

export function filterCommandCenterItems(items: readonly CommandCenterItem[], query: string): CommandCenterItem[] {
  const trimmed = query.trim();
  const commandsOnly = trimmed.startsWith(">");
  const normalize = (value: string) => value.normalize("NFKC").toLocaleLowerCase();
  const typed = (commandsOnly ? trimmed.slice(1) : trimmed).normalize("NFKC").split(/\s+/).filter(Boolean);
  const candidates = commandsOnly ? items.filter(item => item.kind === "command") : items;
  const search = (words: string[], text: (value: string) => string) => {
    const containsAll = (value: string) => { const haystack = text(value); return words.every(word => haystack.includes(word)); };
    const matches = candidates.filter(item => containsAll(item.kind === "conversation" ? item.label
      : [item.label, item.detail, ...(item.keywords ?? [])].join(" ")));
    // Stable sort preserves input order inside each match grade.
    return matches.sort((a, b) => Number(containsAll(b.label)) - Number(containsAll(a.label)));
  };
  const matches = search(typed.map(word => word.toLocaleLowerCase()), normalize);
  // Hangul being composed or typed in English mode is tried only when the query as typed found nothing.
  // NFKC turns a lone compatibility jamo (ㅇ) into a conjoining one, unlike the jamo a syllable splits into. Keep those.
  const keepJamo = (value: string) => value.replace(/[^\u3131-\u318E]+/g, part => part.normalize("NFKC"));
  const words = keepJamo(commandsOnly ? trimmed.slice(1) : trimmed).split(/\s+/).filter(Boolean);
  const jamo = words.map(searchJamo).filter(word => word !== undefined);
  if (matches.length || !words.length || jamo.length !== words.length) return matches;
  return search(jamo, value => hangulJamo(keepJamo(value).toLocaleLowerCase()));
}

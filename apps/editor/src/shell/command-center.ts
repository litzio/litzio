import type { LucideIcon } from "lucide-react";
import { hangulJamo, searchJamo } from "../qwerty-hangul.ts";
import type { ConversationState } from "./useAssistantConversationList.ts";

/** A view of existing shell actions, rebuilt from the current tab and operation state. */
export type CommandCenterItem = {
  id: string;
  label: string;
  keywords?: string[];
  detail?: string;
  openTab?: boolean;
  webUrl?: string;
  /** A disambiguating parent in the tab label belongs to the path grade. */
  fileName?: string;
  shortcut?: string;
  ariaShortcut?: string;
  disabled?: boolean;
  /** A command opening another surface owns its focus after the center has closed. */
  takesFocus?: boolean;
  run(): void;
} & ({ kind: "tab" | "document" | "file" | "command" | "web"; icon: LucideIcon }
  | { kind: "conversation"; state: ConversationState | undefined });

const labels = {
  document: "Documents", file: "File", conversation: "Conversations", command: "Commands", web: "Web page",
  tab: "Open tabs", path: "Folder name matches", recent: "Recent commands",
} as const;
type Group = keyof typeof labels;
type Options = { fullscreen?: boolean; assistantOnly?: boolean; recent?: string[]; address?: CommandCenterItem; pages?: CommandCenterItem[] };

export function commandCenterResults(items: readonly CommandCenterItem[], query: string, options: Options = {}) {
  const trimmed = query.trim();
  const commandsOnly = trimmed.startsWith(">");
  const input = commandsOnly ? trimmed.slice(1).trim() : trimmed;
  const group = (kind: Group, rows: CommandCenterItem[]) => ({ kind, label: labels[kind], items: rows });
  if (!input && !options.assistantOnly) {
    const commands = items.filter(item => item.kind === "command");
    const recent = (options.recent ?? []).flatMap(id => commands.filter(item => item.id === id && !item.disabled));
    const rest = commands.filter(item => !recent.includes(item));
    const groups = [
      group("tab", options.fullscreen && !commandsOnly ? items.filter(item => item.openTab) : []),
      group("recent", recent),
      group("command", rest.sort((a, b) => Number(!!a.disabled) - Number(!!b.disabled))),
    ].filter(g => g.items.length);
    return { groups, total: groups.reduce((sum, g) => sum + g.items.length, 0) };
  }

  const candidates = items.filter(item => commandsOnly ? !options.assistantOnly && item.kind === "command"
    : !options.assistantOnly || item.kind === "conversation");
  const search = (source: readonly CommandCenterItem[], words: string[], text: (value: string) => string) => {
    const phrase = words.join(" ");
    const contains = (value: string) => words.every(word => value.includes(word));
    const matches: { item: CommandCenterItem; grade: number; kind: Group }[] = [];
    function matchGrade(item: CommandCenterItem) {
      const name = text(item.fileName ?? item.label);
      if (options.assistantOnly) return contains(name) ? 0 : -1;
      if (name === phrase || (item.kind === "document" && name.replace(/\.md$/, "") === phrase)
        || (item.kind === "command" && item.label.endsWith("…") && text(item.label.slice(0, -1)) === phrase)) return 0;
      if (name.startsWith(phrase)) return 1;
      if (contains(name)) return 2;
      if (item.kind === "conversation") return -1;
      const aliases = item.keywords ? name + " " + text(item.keywords.join(" ")) : name;
      if (item.keywords && contains(aliases)) return 3;
      return item.detail && contains(aliases + " " + text(item.detail)) ? 4 : -1;
    }
    for (const item of source) {
      const grade = matchGrade(item);
      if (grade < 0) continue;
      const path = grade === 4 && (item.kind === "document" || item.kind === "file");
      matches.push({ item, grade, kind: path ? "path" : item.kind });
    }
    return matches;
  };
  const typed = input.normalize("NFKC").toLocaleLowerCase().split(/\s+/).filter(Boolean);
  function find(source: readonly CommandCenterItem[]) {
    let matches = search(source, typed, value => value.normalize("NFKC").toLocaleLowerCase());
    // Retry only a complete miss. Keep compatibility jamo intact during width normalization.
    if (!matches.length && input) {
      const keepJamo = (value: string) => value.replace(/[^\u3131-\u318E]+/g, part => part.normalize("NFKC"));
      const words = keepJamo(input).split(/\s+/).filter(Boolean);
      const jamo = words.map(searchJamo).filter(word => word !== undefined);
      if (jamo.length === words.length) matches = search(source, jamo, value => hangulJamo(keepJamo(value).toLocaleLowerCase()));
    }
    return matches;
  }
  // Saved pages must not suppress a keyboard-layout fallback or displace the first existing result.
  const matches = find(candidates.filter(item => item !== options.address));
  if (!commandsOnly && options.pages?.length) {
    const seen = new Set(matches.map(match => match.item.id));
    for (const match of find(options.pages)) if (!seen.has(match.item.id)) matches.push({ ...match, grade: 7 });
  }
  if (options.address) matches.push({ item: options.address, kind: "web", grade: /^https?:\/\//i.test(trimmed) ? -1 : 5 });
  matches.sort((a, b) => a.grade - b.grade || Number(!!b.item.openTab) - Number(!!a.item.openTab));
  const order: Group[] = ["document", "file", "conversation", "command", "web", "tab", "path"];
  const rank = (kind: Group, grade: number) => kind === "path" ? 6 : grade;
  const ranked = order.map(kind => ({ kind, rows: matches.filter(match => match.kind === kind) }))
    .filter(g => g.rows.length)
    .sort((a, b) => rank(a.kind, a.rows[0]!.grade) - rank(b.kind, b.rows[0]!.grade));
  let remaining = options.assistantOnly ? matches.length : 50;
  const groups = ranked.map(({ kind, rows }) => {
    const visible = rows.slice(0, remaining);
    remaining -= visible.length;
    return group(kind, visible.map(row => row.item));
  }).filter(g => g.items.length);
  return { groups, total: matches.length };
}

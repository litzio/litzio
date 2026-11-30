import presets from "./highlight-presets.json" with { type: "json" };

export const HIGHLIGHT_COLORS = ["blue", "green", "teal", "violet", "pink", "amber", "red", "gray"] as const;
export type HighlightColor = typeof HIGHLIGHT_COLORS[number];
export type HighlightWord = { text: string; color: HighlightColor };
export type HighlightSet = { id: string; name: string; words: readonly HighlightWord[] };
export type HighlightState = {
  sets: readonly HighlightSet[];
  /** Document path → set id, or "off" to show none even under a folder default. */
  documents: Readonly<Record<string, string>>;
  /** Folder path → set id for the documents directly in it. */
  folders: Readonly<Record<string, string>>;
};
export const HIGHLIGHT_WORD_MAX = 200;
export const HIGHLIGHT_NAME_MAX = 80;
export const HIGHLIGHT_REQUEST_BYTES = 1024 * 1024;

export const isHighlightColor = (value: unknown): value is HighlightColor => HIGHLIGHT_COLORS.some(color => color === value);
const record = (value: unknown): Record<string, string> => value && typeof value === "object" && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[0].length > 0)) : {};

/** English words and phrases joined by ASCII spaces match case-insensitively. */
export function isEnglishHighlight(text: string): boolean {
  return /^[A-Za-z][A-Za-z0-9'’-]*(?: +[A-Za-z][A-Za-z0-9'’-]*)*$/u.test(text);
}

/** Spaces and letter case are part of the identity only for literal entries. */
export function highlightWordKey(text: string): string {
  return isEnglishHighlight(text) ? text.toLowerCase().replace(/ +/gu, " ") : text;
}

/** A usable entry: one line, trimmed, not empty, not overlong. */
export function highlightWordText(text: string): string | null {
  const value = text.trim();
  return value && !/[\r\n]/u.test(value) && value.length <= HIGHLIGHT_WORD_MAX ? value : null;
}

export function parseHighlightState(value: unknown): HighlightState {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const sets: HighlightSet[] = [];
  for (const item of Array.isArray(input.sets) ? input.sets : []) {
    if (!item || typeof item !== "object") continue;
    const { id, name, words } = item as Record<string, unknown>;
    if (typeof id !== "string" || !id || typeof name !== "string" || sets.some(set => set.id === id)) continue;
    const kept = new Map<string, HighlightWord>();
    for (const word of Array.isArray(words) ? words : []) {
      const raw = word && typeof word === "object" ? (word as Record<string, unknown>).text : null;
      const text = typeof raw === "string" ? highlightWordText(raw) : null;
      const color = word && typeof word === "object" ? (word as Record<string, unknown>).color : null;
      if (text && isHighlightColor(color)) kept.set(highlightWordKey(text), { text, color });
    }
    sets.push({ id, name, words: [...kept.values()] });
  }
  const known = (id: string) => id === "off" || sets.some(set => set.id === id);
  const documents = Object.fromEntries(Object.entries(record(input.documents)).filter(([, id]) => known(id)));
  const folders = Object.fromEntries(Object.entries(record(input.folders)).filter(([, id]) => id !== "off" && known(id)));
  return { sets, documents, folders };
}

export type HighlightSnapshot = HighlightState & { revision: string; aliases: Readonly<Record<string, string>> };
export type HighlightDefinition = Pick<HighlightSet, "name" | "words">;
export const HIGHLIGHT_PRESETS: readonly Readonly<HighlightSet>[] = presets as HighlightSet[];
export function highlightDefinition({ name, words }: HighlightSet): HighlightDefinition {
  return { name, words: words.map(({ text, color }) => ({ text, color })) };
}
export type HighlightAction =
  | { action: "read"; id?: string; path?: string; folder?: string }
  | { action: "export"; id: string }
  | { action: "presets"; id?: string }
  | { action: "create"; name: string; words?: readonly HighlightWord[]; path?: string }
  | { action: "update"; id: string; name?: string; words?: readonly { text: string; color: HighlightColor | null }[] }
  | { action: "delete"; id: string }
  | { action: "apply"; path: string; choice: string | null }
  | { action: "folder"; path: string; choice: string | null; fromDocument?: true }
  | { action: "import-device"; sets: readonly HighlightDefinition[] }
  | ({ action: "import" } & ({ definition: unknown } | { preset: string }));
export type HighlightWrite = Exclude<HighlightAction, { action: "read" | "export" | "presets" }> & { revision?: string };
export const HIGHLIGHT_API = "/api/highlight-sets";

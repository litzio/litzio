import { highlightWordKey, isEnglishHighlight, type HighlightWord } from "../shared/highlight-sets.ts";

export type Matcher = { pattern: RegExp; english: Map<string, HighlightWord>; literal: Map<string, HighlightWord> };
const matchers = new WeakMap<readonly HighlightWord[], Matcher | null>();
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

export function matcherFor(words: readonly HighlightWord[]): Matcher | null {
  if (matchers.has(words)) return matchers.get(words)!;
  const english = new Map<string, HighlightWord>();
  const literal = new Map<string, HighlightWord>();
  for (const word of words) (isEnglishHighlight(word.text) ? english.set(highlightWordKey(word.text), word) : literal.set(word.text, word));
  // Longest first, so a phrase wins over a word it contains.
  const parts = [...words].sort((a, b) => highlightWordKey(b.text).length - highlightWordKey(a.text).length).map(word => isEnglishHighlight(word.text)
    ? `(?<![A-Za-z0-9])(?i:${escape(word.text).replace(/ +/gu, " +")})(?![A-Za-z0-9])` : escape(word.text));
  const matcher = parts.length ? { pattern: new RegExp(parts.join("|"), "gu"), english, literal } : null;
  matchers.set(words, matcher);
  return matcher;
}

/** Match within one uninterrupted piece of text using UTF-16 offsets. */
export function* highlightMatches(text: string, matcher: Matcher) {
  for (const match of text.matchAll(matcher.pattern)) {
    const word = matcher.english.get(highlightWordKey(match[0])) ?? matcher.literal.get(match[0]);
    if (word) yield { from: match.index, to: match.index + match[0].length, color: word.color, text: word.text };
  }
}

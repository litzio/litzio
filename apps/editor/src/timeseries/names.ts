import { i18n } from "../i18n.ts";
import type { Info } from "./api.ts";

export function groupTitle({ name, axis }: Pick<Info["groups"][number], "name" | "axis">, index: number) {
  return name ?? (i18n.t("Group {{n}}", { n: index + 1 }) + (axis.name ? " · " + axis.name : ""));
}

const separator = /[._\-/:\s]/u;

/** Only shorten a group inside its declared parent, at a word boundary. */
export function childTitle(label: string, parent?: string) {
  if (!parent || !label.startsWith(parent) || !separator.test(label.charAt(parent.length))) return label;
  return label.slice(parent.length + 1).trimStart() || label;
}

/** Lengths of the prefixes that end with a separator, longest first. */
function boundaries(text: string) {
  return [...text.matchAll(/[._\-/:\s]/gu)].map(match => match.index + 1).reverse();
}

const readable = (name: string) => (name.match(/\p{L}/gu)?.length ?? 0) >= 2;

function commonPrefix(names: string[]) {
  let length = names[0].length;
  for (const name of names) while (!name.startsWith(names[0].slice(0, length))) length--;
  return names[0].slice(0, length);
}

/** Drops the group name and the words every signal of the group starts with. */
function shorten(names: string[], group?: string) {
  const grouped = group ? names.filter(name => name.startsWith(group) && separator.test(name.charAt(group.length))) : [];
  const inGroup = new Set(grouped);
  const prefix = grouped.length ? grouped[0].slice(0, group!.length + 1) : "";
  const strip = (length: number) => names.map(name => inGroup.has(name) ? name.slice(length) : name);

  const rest = strip(prefix.length);
  if (rest.length > 1) {
    for (const cut of boundaries(commonPrefix(rest))) {
      const short = rest.map(name => name.slice(cut));
      if (cut >= 4 && short.every(readable)) return short;
    }
  }
  // The full group name may be shorter than 4 characters. A part of it is an ordinary prefix.
  const cut = boundaries(prefix).find(cut => (cut === prefix.length || cut >= 4)
    && grouped.every(name => readable(name.slice(cut))));
  return strip(cut ?? 0);
}

/** Falls back to the original name wherever labels collide. Original names are unique in a file. */
function distinct(labels: Map<string, string>) {
  const result = new Map(labels);
  for (;;) {
    const repeated = repeats(result.values());
    const collided = [...result].filter(([name, label]) => label !== name && repeated.has(label));
    if (!collided.length) return result;
    for (const [name] of collided) result.set(name, name);
  }
}

function repeats(labels: Iterable<string>) {
  const seen = new Set<string>(), repeated = new Set<string>();
  for (const label of labels) (seen.has(label) ? repeated : seen).add(label);
  return repeated;
}

export type ShortNames = {
  /** Distinct in the whole file. */
  file: ReadonlyMap<string, string>;
  /** Distinct under the group heading of the signal list. */
  list: ReadonlyMap<string, string>;
};

/** Short names for every signal of a file. They depend on the file alone, not on what the graphs show. */
export function shortNames(groups: { name?: string; title: string; names: string[] }[]): ShortNames {
  const list = new Map<string, string>();
  const bare = groups.map(({ name, names }) => {
    const short = names.length ? shorten(names, name) : [];
    for (const [original, label] of distinct(new Map(names.map((original, i) => [original, short[i]])))) list.set(original, label);
    return short;
  });
  const repeated = repeats(bare.flat());
  const file = new Map(groups.flatMap(({ title, names }, g) => names.map((name, i) => {
    const short = bare[g][i];
    return [name, repeated.has(short) ? title + " · " + short : short] as const;
  })));
  return { list, file: distinct(file) };
}

// A word starts after a separator or at a capital letter: Fault|Latch_|Over|Current.
const wordStart = /(?<=[\s._\-/:·])(?![\s._\-/:·])|(?<=[\p{Ll}\d])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/gu;

/** The first index that passes, or the length, when every later one passes too. */
function search(length: number, passes: (index: number) => boolean) {
  let low = 0, high = length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (passes(middle)) high = middle;
    else low = middle + 1;
  }
  return low;
}

/**
 * Cuts out the middle of a name that is wider than its place. The end tells similar signals apart, so it
 * keeps about ten letters and starts at a word if one fits. In a narrow place it is all that remains.
 * @param measure The width of the part between two offsets.
 */
export function shortenName(name: string, width: number, ellipsis: number, measure: (from: number, to: number) => number) {
  const end = name.length;
  if (measure(0, end) <= width) return name;
  const room = width - ellipsis;
  if (room <= 0) return "…";
  const offsets = [0];
  for (const char of name) offsets.push(offsets.at(-1)! + char.length);
  const words = [...name.matchAll(wordStart)].map(match => match.index).filter(from => from > 0 && from < end);
  // Both lists start with the longest end, and measuring is slow in a long list of names.
  const longest = (starts: number[], limit: number) => starts[search(starts.length, i => measure(starts[i], end) <= limit)];
  const word = longest(words, room);
  const tail = words.findLast(from => from >= word && end - from >= 10) ?? word ?? longest(offsets, words.length ? room : room / 2);
  const rest = room - measure(tail, end);
  const head = search(offsets.length, i => measure(0, offsets[i]) > rest) - 1;
  // Fewer letters than this say little about the name, so the end takes their place.
  if (head < 4) return "…" + name.slice(word ?? longest(offsets, room));
  return name.slice(0, offsets[head]).trimEnd() + "…" + name.slice(tail);
}

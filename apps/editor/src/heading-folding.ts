import { Extension } from "@tiptap/core";
import { sectionRange } from "@litzio/core/section";
import type { Node as PmNode } from "@tiptap/pm/model";
import { AllSelection, Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { sectionMarkers } from "./editor-section-markers.ts";
import { documentViewBaseline, isDocumentViewChange } from "./document-view-change.ts";
import { brand } from "../../../brand.ts";
import { FOLD_HEADING_SHORTCUT, isMac } from "./shortcuts.ts";

type Fold = { heading: number; from: number; to: number };
type Folding = {
  available: Map<number, Fold>;
  folded: readonly Fold[];
  decorations: DecorationSet;
};
type FoldChange = { toggle: number } | { all: boolean } | { reveal: readonly Fold[] };
export const foldingKey = new PluginKey<Folding>("headingFolding");

function sections(doc: PmNode): Map<number, Fold> {
  const markers = sectionMarkers(doc);
  const offsets: number[] = [];
  doc.forEach((_node, pos) => offsets.push(pos));
  offsets.push(doc.content.size);
  const result = new Map<number, Fold>();
  markers.forEach((level, index) => {
    if (typeof level !== "number") return;
    const { end } = sectionRange(markers, index);
    if (end > index + 1) {
      const heading = offsets[index]!;
      result.set(heading, { heading, from: offsets[index + 1]!, to: offsets[end]! });
    }
  });
  return result;
}

function intersects(fold: Fold, from: number, to: number): boolean {
  return from === to ? fold.from <= from && from < fold.to : from < fold.to && to > fold.from;
}

function decorate(doc: PmNode, available: Map<number, Fold>, folded: readonly Fold[]): Folding {
  const decorations: Decoration[] = [];
  const ranges = [...folded].sort((a, b) => a.from - b.from);
  let index = 0, end = -1;
  doc.forEach((node, pos) => {
    while (ranges[index] && ranges[index]!.from <= pos) end = Math.max(end, ranges[index++]!.to);
    if (pos < end) decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: "heading-fold-hidden" }));
  });
  return { available, folded, decorations: DecorationSet.create(doc, decorations) };
}

/** A remembered fold requires a unique heading name and matching position. */
function headingKeys(doc: PmNode) {
  const headings = new Map<string, { pos: number; level: number } | undefined>();
  doc.forEach((node, pos) => {
    if (node.type.name !== "heading") return;
    const title = node.textContent;
    headings.set(title, headings.has(title) ? undefined : { pos, level: Number(node.attrs.level) });
  });
  const keys = new Map<number, string>();
  for (const [title, heading] of headings) {
    if (heading) keys.set(heading.pos, JSON.stringify([heading.level, title, heading.pos]));
  }
  return keys;
}

function storageKey(path: string) {
  return `${brand.storagePrefix}.headingFolding.v2:${path}`;
}

function readFolds(path: string): Set<string> {
  if (path) try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(path)) ?? "null");
    if (Array.isArray(value)) return new Set(value.filter(key => typeof key === "string"));
  } catch { /* Storage is optional. */ }
  return new Set();
}

export function headingFoldingPlugin(getPath = () => ""): Plugin<Folding> {
  return new Plugin<Folding>({
    key: foldingKey,
    state: {
      init(_, { doc, selection }) {
        const available = sections(doc);
        const remembered = readFolds(getPath());
        const keys = remembered.size ? headingKeys(doc) : new Map();
        return decorate(doc, available, [...available.values()].filter(fold => remembered.has(keys.get(fold.heading) ?? "") && !intersects(fold, selection.from, selection.to)));
      },
      apply(tr, previous) {
        const change = tr.getMeta(foldingKey) as FoldChange | undefined;
        let folded = previous.folded;
        if (!change && !tr.docChanged && !tr.selectionSet) return previous;
        const available = tr.docChanged ? sections(tr.doc) : previous.available;
        if (tr.docChanged && folded.length) {
          const rebase = documentViewBaseline(tr);
          const before = rebase ? headingKeys(tr.before) : undefined;
          const after = rebase ? new Map([...headingKeys(tr.doc)].map(([pos, key]) => [key, pos])) : undefined;
          folded = folded.flatMap(fold => {
            const mapped = tr.mapping.mapResult(fold.heading, 1);
            const key = before?.get(fold.heading);
            // setNodeMarkup can replace a heading's boundary while preserving its text.
            const inside = mapped.deleted ? tr.mapping.mapResult(fold.heading + 1, 1) : undefined;
            const position = !mapped.deleted ? mapped.pos
              : inside && !inside.deleted ? inside.pos - 1 : key === undefined ? undefined : after?.get(key);
            const next = position === undefined ? undefined : available.get(position);
            return next ? [next] : [];
          });
        }
        if (change && "all" in change) folded = change.all ? [...available.values()] : [];
        if (change && "toggle" in change) {
          const target = available.get(change.toggle);
          if (target) folded = folded.includes(target) ? folded.filter(fold => fold !== target) : [...folded, target];
        }
        if (change && "reveal" in change) folded = folded.filter(fold => !change.reveal.includes(fold));
        if (tr.selectionSet || tr.docChanged) {
          const { from, to } = tr.selection;
          folded = folded.filter(fold => !intersects(fold, from, to));
        }
        if (available === previous.available && folded.length === previous.folded.length &&
            folded.every((fold, index) => fold === previous.folded[index])) return previous;
        return decorate(tr.doc, available, folded);
      },
    },
    props: {
      decorations: state => foldingKey.getState(state)?.decorations,
      handleDOMEvents: {
        keydown(view, event) {
          const folding = foldingKey.getState(view.state);
          if (!folding || event.isComposing || view.composing || event.target !== view.dom) return false;
          const mod = isMac() ? event.metaKey : event.ctrlKey;
          if (mod && event.altKey && !event.shiftKey && event.key.toLowerCase() === FOLD_HEADING_SHORTCUT.binding.at(-1)) {
            const { $head } = view.state.selection;
            if (!$head.depth) return false;
            const position = $head.before(1);
            const tr = changeHeadingFolds(view.state, { toggle: position });
            if (!tr) return false;
            view.dispatch(tr);
            event.preventDefault();
            return true;
          }
          if (!folding.folded.length) return false;
          if (!view.editable && mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "a") {
            view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
            event.preventDefault();
            return true;
          }
          if (view.editable) revealBeforeArrowNavigation(view, event);
          return false;
        },
      },
    },
    view(view) {
      let path = getPath();
      let saved = JSON.stringify([...readFolds(path)]);
      return {
        update(view, previous) {
          const state = foldingKey.getState(view.state);
          const nextPath = getPath();
          const relocated = nextPath !== path;
          path = nextPath;
          if (!path || !state || (!relocated && state === foldingKey.getState(previous))) return;
          const keys = state.folded.length ? headingKeys(view.state.doc) : new Map();
          const remembered = state.folded.flatMap(fold => {
            const key = keys.get(fold.heading);
            return key === undefined ? [] : [key];
          });
          const value = JSON.stringify(remembered);
          if (!relocated && value === saved) return;
          saved = value;
          try {
            if (remembered.length) localStorage.setItem(storageKey(path), value);
            else localStorage.removeItem(storageKey(path));
          } catch { /* Storage is optional. */ }
        },
      };
    },
  });
}

/** Layout-based arrow movement skips display:none blocks. Reveal before either view moves. */
export function revealBeforeArrowNavigation(view: EditorView, event: KeyboardEvent): void {
  const arrows = { ArrowDown: "down", ArrowUp: "up", ArrowLeft: "left", ArrowRight: "right" } as const;
  const direction = arrows[event.key as keyof typeof arrows];
  const folded = foldingKey.getState(view.state)?.folded;
  const { $head } = view.state.selection;
  if (!direction || !folded?.length || !$head.depth || event.isComposing || view.composing ||
      event.target !== view.dom || !view.endOfTextblock(direction)) return;
  const backward = direction === "up" || direction === "left";
  const edge = backward ? $head.before(1) - 1 : $head.after(1);
  const reveal = folded.filter(fold => intersects(fold, edge, edge));
  if (reveal.length) view.dispatch(changeHeadingFolds(view.state, { reveal })!);
}

/** Reveal hidden blocks for a visual target that keeps the existing caret. */
export function revealFoldedBlocks(state: EditorState, indexes: readonly number[]): Transaction | undefined {
  const folded = foldingKey.getState(state)?.folded;
  if (!folded?.length || !indexes.length) return;
  const targets = new Set(indexes);
  const reveal = new Set<Fold>();
  state.doc.forEach((_node, pos, index) => {
    if (targets.has(index)) for (const fold of folded) {
      if (intersects(fold, pos, pos)) reveal.add(fold);
    }
  });
  return reveal.size ? changeHeadingFolds(state, { reveal: [...reveal] }) : undefined;
}

export function changeHeadingFolds(state: EditorState, change: FoldChange): Transaction | undefined {
  const folding = foldingKey.getState(state);
  if (!folding || ("toggle" in change && !folding.available.has(change.toggle))) return;
  const tr = state.tr.setMeta(foldingKey, change).setMeta("addToHistory", false);
  const closing = "all" in change && change.all ? [...folding.available.values()]
    : "toggle" in change && !folding.folded.some(fold => fold.heading === change.toggle) ? [folding.available.get(change.toggle)!] : [];
  const { from, to } = state.selection;
  const covering = closing.find(fold => intersects(fold, from, to));
  if (covering) tr.setSelection(TextSelection.create(state.doc, covering.heading + 1));
  return tr;
}

/** The old-coordinate ranges of every step, including edits without a positional map. */
function touchedFolds(tr: Transaction, folded: readonly Fold[]): Fold[] {
  const touched = new Set<Fold>();
  tr.steps.forEach((step, index) => {
    const back = tr.mapping.slice(0, index).invert();
    const visit = (from: number, to: number) => {
      from = back.map(from, 1);
      to = back.map(to, -1);
      for (const fold of folded) if (intersects(fold, from, Math.max(from, to))) touched.add(fold);
    };
    let mapped = false;
    step.getMap().forEach((from, to) => { mapped = true; visit(from, to); });
    if (!mapped) {
      if ("from" in step && "to" in step && typeof step.from === "number" && typeof step.to === "number") visit(step.from, step.to);
      else if ("pos" in step && typeof step.pos === "number") visit(step.pos, step.pos);
    }
  });
  return [...touched];
}

export const headingFolding = (getPath: () => string, onRevealEdit: () => void) => Extension.create({
  name: "headingFolding",
  addProseMirrorPlugins: () => [headingFoldingPlugin(getPath)],
  dispatchTransaction({ transaction, next }) {
    const state = this.editor.state;
    const folded = foldingKey.getState(state)?.folded;
    if (folded?.length && transaction.docChanged && !isDocumentViewChange(transaction)) {
      const reveal = touchedFolds(transaction, folded);
      if (reveal.length) {
        next(changeHeadingFolds(state, { reveal })!);
        onRevealEdit();
        return;
      }
    }
    next(transaction);
  },
});

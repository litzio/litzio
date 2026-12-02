import { createTokenizer } from "myst-parser";
import { installedRule } from "./tokenizer-rule.ts";

export function frontMatterOpener(source: string): string | undefined {
  return /^(-{3,})[\t ]*(?=[\r\n]|$)/.exec(source)?.[1];
}

/** MyST can tokenize directive bodies from line zero again, with the same
 * environment or a fresh one that shares the document's VFile. Only the
 * original block pass may produce a front matter token. */
export function restrictFrontMatter(tokenizer: ReturnType<typeof createTokenizer>): void {
  const documentTokens = new WeakMap<object, object>();
  tokenizer.core.ruler.before("block", "litzio_document_tokens", state => {
    const document = state.env.vfile ?? state.env;
    if (!documentTokens.has(document)) documentTokens.set(document, state.tokens);
  });

  const rule = installedRule(tokenizer.block.ruler, "front_matter");
  tokenizer.block.ruler.at("front_matter", (state, start, end, silent) => {
    if (start !== 0 || state.tokens.length !== 0 || state.bMarks[0] + state.tShift[0] !== 0 ||
        documentTokens.get(state.env.vfile ?? state.env) !== state.tokens || !frontMatterOpener(state.src)) return false;
    return rule(state, start, end, silent);
  });
}

export function createDocumentTokenizer(options: Parameters<typeof createTokenizer>[0]) {
  const tokenizer = createTokenizer(options);
  restrictFrontMatter(tokenizer);
  return tokenizer;
}

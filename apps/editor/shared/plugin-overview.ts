import { displayMarkdown } from "./display-markdown.ts";

export function overviewImageFile(src: string) {
  try { return decodeURIComponent(src).replace(/^(?:\.\/)+/, ""); }
  catch { return ""; }
}

/** Use the same tokens for local image discovery and display. Keep source line numbers. */
export function parseOverview(markdown: string) {
  const md = displayMarkdown();
  const source = markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")
    .replace(/^---[ \t]*\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?=\n|$)/, header => header.replace(/[^\n]/g, ""));
  // Recognize even forbidden destinations for diagnostics. No default image or link output.
  md.validateLink = () => true;
  md.renderer.rules.image = (tokens, index) => md.utils.escapeHtml(tokens[index].content);
  md.renderer.rules.link_open = md.renderer.rules.link_close = () => "";

  // markdown-it 13 pads every short row to the header width. Bound expansion
  // during tokenization, before a small input can create millions of cells.
  const maxCells = 65_536;
  let cells = 0;
  const oversized = new Error("Table expansion limit");
  md.block.ruler.before("table", "overview_cells", state => {
    if (state.tokens.length === 0) {
      const push = state.push.bind(state);
      state.push = (type, tag, nesting) => {
        if ((type === "td_open" || type === "th_open") && ++cells > maxCells) throw oversized;
        return push(type, tag, nesting);
      };
    }
    return false;
  });
  try { return { md, tokens: md.parse(source, {}) }; }
  catch (error) {
    if (error !== oversized) throw error;
    md.disable(["table", "overview_cells"]);
    return { md, tokens: md.parse(source, {}) };
  }
}

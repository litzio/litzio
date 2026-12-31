import MarkdownIt from "markdown-it";

/** Display only. Raw HTML stays text, and automatic links stay disabled. */
export function displayMarkdown(controls = false) {
  const md = new MarkdownIt({ html: false, linkify: false, typographer: false });
  for (const [type, className] of Object.entries({ paragraph_open: "paragraph", heading_open: "heading", table_open: "table", bullet_list_open: "list", ordered_list_open: "list" })) {
    md.renderer.rules[type] = (tokens, index, options, _env, renderer) => {
      tokens[index].attrJoin("class", className);
      return renderer.renderToken(tokens, index, options);
    };
  }
  const fence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (...args) => `<div class="code-block">${controls ? '<div class="code-block-controls"></div>' : ""}${fence(...args)}</div>`;
  const code = md.renderer.rules.code_block!;
  md.renderer.rules.code_block = (...args) => `<div class="code-block">${controls ? '<div class="code-block-controls"></div>' : ""}${code(...args)}</div>`;
  return md;
}

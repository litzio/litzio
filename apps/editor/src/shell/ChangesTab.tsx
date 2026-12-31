import { useLayoutEffect, useMemo, useRef } from "react";
import { productName } from "../../../../brand.ts";
import type { InstalledChanges } from "../../shared/desktop-bridge.ts";
import { displayMarkdown } from "../../shared/display-markdown.ts";
import { Button } from "../components/ui/button.tsx";
import { applyNumberColumns, numberFont, onFontsLoaded } from "../heading-number-columns.ts";
import { i18n } from "../i18n.ts";

/** Display only. The sole navigation out of the bundled text is the installed tag button. */
export function renderChanges(markdown: string) {
  const md = displayMarkdown();
  md.renderer.rules.image = (tokens, index) => md.utils.escapeHtml(tokens[index]!.content);
  md.renderer.rules.link_open = md.renderer.rules.link_close = () => "";
  const tokens = md.parse(markdown, {});
  const headings = tokens.filter(token => token.type === "heading_open" && token.level === 0);
  const level = Math.min(...headings.map(token => Number(token.tag.slice(1))));
  let ordinal = 0;
  for (const [index, token] of tokens.entries()) {
    if (token.type !== "heading_open" || token.level || token.tag !== `h${level}`) continue;
    const first = tokens[index + 1]?.children?.find(child => child.content);
    const prefix = first?.type === "text" && /^(\d+(?:\.\d+)*[.)]|\(\d+\)|\[\d+\])(?:\s+|$)/.exec(first.content);
    if (prefix && first) first.content = first.content.slice(prefix[0].length);
    token.attrSet("data-block", "heading");
    token.attrSet("data-heading-number", prefix ? prefix[1]! : `${ordinal + 1}.`);
    ordinal++;
  }
  return md.renderer.render(tokens, md.options, {});
}

export function ChangesTab({ changes, openWeb, disabled }: {
  changes: InstalledChanges;
  openWeb(url: string): void;
  disabled: boolean;
}) {
  const body = useRef<HTMLDivElement>(null);
  const html = useMemo(() => renderChanges(changes.markdown), [changes.markdown]);
  useLayoutEffect(() => {
    const root = body.current!;
    const nodes = [...root.querySelectorAll<HTMLElement>("[data-heading-number]")];
    if (!nodes.length) return;
    const headings = nodes.map(node => ({ level: Number(node.tagName.slice(1)), number: node.dataset.headingNumber! }));
    const fit = () => applyNumberColumns(root, "--heading-number-column-h", headings,
      () => numberFont(getComputedStyle(nodes[0]!, "::before")));
    fit();
    return onFontsLoaded(fit);
  }, [html]);
  return <div className="document-column">
    <article className="document" data-read-only="true">
      <div className="document-editor">
        <h1 className="heading">{productName(i18n.language)} {changes.version}</h1>
        <div ref={body} lang="ko" className="document-editor plain-markdown" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
      <Button variant="outline" size="sm" className="mt-[var(--space-6)]" disabled={disabled}
        onClick={() => openWeb(changes.url)}>{i18n.t("View full release notes")}</Button>
    </article>
  </div>;
}

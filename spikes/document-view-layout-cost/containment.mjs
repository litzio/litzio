const preview = ".screen-document-view-scroll";
const editor = '.document-scroll[data-active="true"]';

export function containment(surface, variant) {
  const scope = surface === "compare" ? preview : editor;
  const block = scope + " .tiptap > [data-source-path]";
  const declarations = {
    auto: "content-visibility: auto; contain-intrinsic-block-size: auto 40px;",
    layout: "contain: layout style;",
  };
  return declarations[variant] ? `@media screen { ${block} { ${declarations[variant]} } }` : "";
}

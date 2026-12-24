import { createRequire } from "node:module";

const { parse } = createRequire(new URL("../packages/plugin-sdk/package.json", import.meta.url))("@babel/parser");

function memberName(node: any): string | undefined {
  if (node?.type !== "MemberExpression" && node?.type !== "OptionalMemberExpression") return;
  return node.computed ? node.property.value : node.property.name;
}

export function checkEditorCryptoBoundary(file: string, source: string): void {
  if (!file.startsWith("apps/editor/src/") || !source.includes("randomUUID")) return;
  const { program } = parse(source, { sourceType: "module", plugins: file.endsWith("x") ? ["typescript", "jsx"] : ["typescript"] });
  function visit(node: any): void {
    if ((node.type === "CallExpression" || node.type === "OptionalCallExpression") && memberName(node.callee) === "randomUUID") {
      const receiver = node.callee.object;
      if (receiver.type === "Identifier" && receiver.name === "crypto" ||
          memberName(receiver) === "crypto" && ["window", "globalThis", "self"].includes(receiver.object.name)) {
        throw new Error(`${file}:${node.loc.start.line}: crypto.randomUUID requires a secure context. Use crypto.getRandomValues for HTTP.`);
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(item => { if (item?.type) visit(item); });
      else if (child && typeof child === "object" && "type" in child) visit(child);
    }
  }
  visit(program);
}

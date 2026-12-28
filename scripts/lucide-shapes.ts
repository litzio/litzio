import { readdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Read the icon nodes and aliases from the Editor's installed Lucide version. */
export async function lucideShapes(dist: string) {
  const read = (file: string) => import(pathToFileURL(path.join(dist, file)).href);
  const { icons, ...exported } = await read("lucide-react.mjs");
  const files = readdirSync(path.join(dist, "icons")).filter(file => file.endsWith(".mjs") && file !== "index.mjs");
  const nodes = new Map((await Promise.all(files.map(file => read(`icons/${file}`))))
    .filter(module => module.__iconData).map(module => [module.default, module.__iconData.node]));
  const names = new Map(Object.entries(icons).map(([name, icon]) => [icon, name]));
  const shapes = Object.fromEntries([...names].map(([icon, name]) => [name, nodes.get(icon)]));
  // Skip the LucideX and XIcon spellings of each name.
  const aliases = Object.fromEntries(Object.entries(exported)
    .filter(([name, icon]) => names.has(icon) && !Object.hasOwn(shapes, name) && !/^Lucide|Icon$/.test(name))
    .map(([name, icon]) => [name, names.get(icon)]));
  return { shapes, aliases };
}

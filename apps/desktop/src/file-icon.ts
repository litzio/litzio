export const sizes = [16, 20, 24, 32, 48, 256];
export type IconLibrary = { shapes: Record<string, [string, Record<string, string>][]>, aliases: Record<string, string> };

/** Only the build's Lucide nodes enter the SVG. The manifest supplies a lookup key. */
export function fileIconSvg({ shapes, aliases }: IconLibrary, name: string, size: number) {
  const key = Object.hasOwn(aliases, name) ? aliases[name] : name;
  const nodes = Object.hasOwn(shapes, key) ? shapes[key] : shapes.FileText;
  const glyph = nodes.map(([tag, attributes]) =>
    `<${tag} ${Object.entries(attributes).filter(([key]) => key !== "key").map(([key, value]) => `${key}="${value}"`).join(" ")}/>`).join("");
  // Indigo on paper. Small sizes use the whole square and a pale keyline on dark desktops.
  const small = size <= 24;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32" stroke-linejoin="round" stroke-linecap="round">
    ${small ? '<rect x=".5" y=".5" width="31" height="31" rx="6" fill="#f5f5ff"/>' :
    '<path d="M6 1H20L28 9V29Q28 31 26 31H6Q4 31 4 29V3Q4 1 6 1Z" fill="white" stroke="#8587a6"/><path d="M20 1V7Q20 9 22 9H28" fill="#dedfff" stroke="#8587a6"/>'}
    <g transform="${small ? "translate(1 1) scale(1.25)" : "translate(5.5 9.5) scale(.875)"}" fill="none" stroke="#5559d0" stroke-width="${size <= 32 ? 2.2 : 1.9}">${glyph}</g>
  </svg>`;
}

/** Self-contained so it can run in the primary window's isolated world, without a second window. */
export async function rasterize(svgs: string[]): Promise<string[]> {
  const frames: string[] = [];
  for (const svg of svgs) {
    const image = new Image();
    image.src = "data:image/svg+xml;base64," + btoa(svg);
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = image.width;
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    frames.push(canvas.toDataURL("image/png").split(",")[1]);
  }
  return frames;
}

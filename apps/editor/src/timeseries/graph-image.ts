import { dashes, paintPlot, paintTimes, type PlotLine } from "./draw.ts";
import { axis, bottom, left, right, top, type Range } from "./geometry.ts";
import { shortenName } from "./names.ts";

type ImagePlot = {
  canvas: HTMLCanvasElement;
  title: string;
  lines: (PlotLine & { label: string })[];
  y: Range;
  unit?: string;
};

export const presets = ["800×450", "1280×720", "1600×900", "1920×1080"];
export const defaultSize = "1600×900";

export function imageSize(value: string) {
  if (value === "screen") return value;
  const [w, h] = value.split("×").map(Number);
  return value === w + "×" + h && validDimension(w, 640, 3840) && validDimension(h, 360, 2160)
    ? value : defaultSize;
}

export function validDimension(value: number, min: number, max: number) {
  return Number.isInteger(value) && value >= min && value <= max;
}

const pad = 16, row = 22, header = 40;
const sample = 20, labelX = sample + 6;

export function imageLayout(size: string) {
  const [pixels, height] = size.split("×").map(Number);
  const width = 800;
  const scale = pixels / width;
  const available = height / scale - header - row - pad;
  // Leave at least three 40px tick intervals between the margins.
  const plotHeight = (extraRows: number) => Math.max(top + bottom + 120, available - axis - extraRows * row);
  return { width, scale, plotHeight, queryWidth: Math.round((width - left - right) * scale) };
}

// The picture is always light, whatever the app shows.
const paper: Record<string, string> = {
  "--id-color-text-muted": "--id-color-accent-graphite-paper",
  "--id-color-interaction": "--id-color-accent-indigo-paper",
  "--id-color-surface": "--id-color-pdf-paper",
};

export function graphImage(file: string, plots: ImagePlot[], range: Range, cursors: Range, fixed: ReturnType<typeof imageLayout> | undefined, all: boolean) {
  const output = document.createElement("canvas");
  const ctx = output.getContext("2d")!;
  const style = getComputedStyle(plots[0].canvas.isConnected ? plots[0].canvas : document.documentElement);
  const color = (token: string) => style.getPropertyValue(paper[token] ?? token + "-paper");
  const ink = color("--id-color-text");
  const font = style.fontFamily;
  const width = fixed?.width ?? plots[0].canvas.clientWidth;
  const scale = fixed?.scale ?? 2;
  const heading = "600 14px " + font;
  const body = "14px " + font;
  let height = header;

  // Measure legend wrapping before resizing the canvas.
  const layout = plots.map(({ canvas, title, lines, y, unit }, index) => {
    if (!fixed && (width <= left + right || canvas.clientHeight <= top + bottom)) throw new Error("Empty plot");
    ctx.font = heading;
    const titleY = height;
    let x = pad + ctx.measureText(title).width + 20;
    ctx.font = body;
    const legend = lines.map(({ label: name, token, dash }) => {
      const label = shortenName(name, width - 2 * pad - labelX, ctx.measureText("…").width,
        (from, to) => ctx.measureText(name.slice(from, to)).width);
      const size = labelX + ctx.measureText(label).width;
      if (x + size > width - pad) {
        height += row;
        x = pad;
      }
      const item = { x, y: height, label, token, dash };
      x += size + 20;
      return item;
    });
    height += row;
    const plotY = height;
    const h = fixed ? fixed.plotHeight(all ? 0 : (plotY - titleY) / row - 1) : canvas.clientHeight;
    const lowest = index === plots.length - 1;
    height += h + (lowest ? axis : 0) + pad;
    return { title, titleY, legend, plotY, h, lines, y, unit, lowest };
  });

  output.width = Math.round(width * scale);
  output.height = Math.round(height * scale);
  ctx.scale(scale, scale);
  ctx.fillStyle = color("--id-color-surface");
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "middle";
  ctx.font = "600 16px " + font;
  ctx.fillStyle = ink;
  ctx.fillText(file, pad, 20, width - 2 * pad);
  for (const { title, titleY, legend, plotY, h, lines, y, unit, lowest } of layout) {
    ctx.font = heading;
    ctx.fillText(title, pad, titleY + row / 2);
    ctx.font = body;
    for (const item of legend) {
      ctx.strokeStyle = color(item.token);
      ctx.lineWidth = 2;
      ctx.setLineDash([...dashes[item.dash]]);
      ctx.beginPath();
      ctx.moveTo(item.x, item.y + row / 2);
      ctx.lineTo(item.x + sample, item.y + row / 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillText(item.label, item.x + labelX, item.y + row / 2);
    }
    ctx.save();
    ctx.translate(0, plotY);
    paintPlot(ctx, width, h, font, color, range, y, cursors, lines, unit);
    ctx.translate(0, h);
    if (lowest) paintTimes(ctx, width, axis, font, color, range);
    ctx.restore();
  }
  return new Promise<Blob>((resolve, reject) => {
    output.toBlob(blob => blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png");
  });
}

export function downloadPng(png: Blob, name: string) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(png);
  link.href = url;
  link.download = name.replace(/[<>:"/\\|?*]/gu, "-");
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

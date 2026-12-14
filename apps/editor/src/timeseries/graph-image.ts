import { paintPlot, type PlotLine } from "./draw.ts";
import { bottom, left, right, top, type Range } from "./geometry.ts";

type ImagePlot = {
  canvas: HTMLCanvasElement;
  title: string;
  lines: (PlotLine & { label: string })[];
  y: Range;
};

export function graphImage(file: string, plots: ImagePlot[], range: Range, cursors: Range) {
  const output = document.createElement("canvas");
  const ctx = output.getContext("2d")!;
  const style = getComputedStyle(plots[0].canvas);
  const color = (token: string) => style.getPropertyValue(token === "--id-color-text-muted" ? "--id-color-accent-graphite-paper" : token + "-paper");
  const ink = color("--id-color-text");
  const font = style.fontFamily;
  const width = plots[0].canvas.clientWidth;
  const pad = 16, row = 22;
  const heading = "600 14px " + font;
  const body = "14px " + font;
  let height = 40;

  // Measure before resizing the canvas. Each legend grows independently of its plot.
  const layout = plots.map(({ canvas, title, lines, y }) => {
    if (width <= left + right || canvas.clientHeight <= top + bottom) throw new Error("Empty plot");
    ctx.font = heading;
    const titleY = height;
    let x = pad + ctx.measureText(title).width + 20;
    ctx.font = body;
    const legend = lines.map(({ label, token }) => {
      const size = 20 + ctx.measureText(label).width;
      if (x + size > width - pad) {
        height += row;
        x = pad;
      }
      const item = { x, y: height, label, token };
      x += size + 20;
      return item;
    });
    height += row;
    const plotY = height;
    height += canvas.clientHeight + pad;
    return { title, titleY, legend, plotY, h: canvas.clientHeight, lines, y };
  });

  output.width = width * 2;
  output.height = height * 2;
  ctx.scale(2, 2);
  ctx.fillStyle = style.getPropertyValue("--id-color-pdf-paper");
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "middle";
  ctx.font = "600 16px " + font;
  ctx.fillStyle = ink;
  ctx.fillText(file, pad, 20, width - 2 * pad);
  for (const { title, titleY, legend, plotY, h, lines, y } of layout) {
    ctx.font = heading;
    ctx.fillText(title, pad, titleY + row / 2);
    ctx.font = body;
    for (const item of legend) {
      ctx.fillStyle = color(item.token);
      ctx.fillRect(item.x, item.y + row / 2 - 2, 14, 4);
      ctx.fillStyle = ink;
      ctx.fillText(item.label, item.x + 20, item.y + row / 2, width - 2 * pad - 20);
    }
    ctx.save();
    ctx.translate(0, plotY);
    paintPlot(ctx, width, h, font, color, range, y, cursors, lines);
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

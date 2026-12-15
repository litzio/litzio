import type { BrowserWindow } from "electron";
import type { ScreenBounds } from "../../editor/shared/desktop-bridge.ts";
import { SCREEN_CAPTURE_EDGE } from "../../editor/shared/screen-check.ts";

// DOM coordinates are CSS pixels. capturePage takes DIPs and applies the display scale itself.
// Round inward so fractional edges never extend into a neighbouring pane.
export function captureBounds(input: unknown, zoom: number, [width, height]: number[]): ScreenBounds {
  const { x, y, width: w, height: h } = (input ?? {}) as ScreenBounds;
  if (![x, y, w, h, zoom].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0 || zoom <= 0) {
    throw new Error("Invalid screen bounds.");
  }
  const left = Math.ceil(x * zoom), top = Math.ceil(y * zoom);
  const right = Math.floor((x + w) * zoom), bottom = Math.floor((y + h) * zoom);
  // Fractional display scales can put the CSS edge a fraction of a DIP beyond
  // getContentSize(). Validate the exact integer rectangle passed to Electron.
  if (right <= left || bottom <= top || right > width! || bottom > height!) throw new Error("Invalid screen bounds.");
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export async function capturePluginScreen(window: BrowserWindow, bounds: unknown) {
  const contents = window.webContents;
  const rect = captureBounds(bounds, contents.getZoomFactor(), window.getContentSize());
  const image = await contents.capturePage(rect);
  if (image.isEmpty()) throw new Error("Empty screen capture.");
  const scaleFactor = Math.max(...image.getScaleFactors());
  const { width, height } = image.getSize();
  const edge = Math.max(width, height);
  const png = edge * scaleFactor > SCREEN_CAPTURE_EDGE
    ? image.resize(width >= height ? { width: SCREEN_CAPTURE_EDGE } : { height: SCREEN_CAPTURE_EDGE }).toPNG()
    : image.toPNG({ scaleFactor });
  // PNG IHDR dimensions are physical pixels, including on mixed-DPI displays.
  return { png: png.toString("base64"), width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

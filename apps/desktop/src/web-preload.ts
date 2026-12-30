import { ipcRenderer } from "electron";
import type { WebBridge, WebEvent } from "../../editor/shared/web-tab.ts";

// Keep the bitmap in the isolated world. Only the canvas, never a URL or a file, backs an overlay.
export const webBridge: WebBridge = {
  async clearData() {
    if (await ipcRenderer.invoke("desktop:web", null, "clear-data") !== true) throw new Error("Web data removal was not confirmed.");
  },
  async run(id, action, value) {
    const result = await ipcRenderer.invoke("desktop:web", id, action, value);
    if (action !== "capture" || typeof value !== "string" || !result) return;
    const canvas = document.getElementById(`snapshot-${id}`);
    if (!(canvas instanceof HTMLCanvasElement) || canvas.dataset.capture !== value) return;
    const { pixels, width } = result;
    const data = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength);
    // NativeImage uses BGRA on Windows.
    for (let i = 0; i < data.length; i += 4) {
      const blue = data[i]!;
      data[i] = data[i + 2]!;
      data[i + 2] = blue;
    }
    const image = new ImageData(data, width);
    canvas.width = width;
    canvas.height = image.height;
    canvas.getContext("2d")?.putImageData(image, 0, 0);
  },
  subscribe(listener) {
    const handler = (_event: Electron.IpcRendererEvent, event: WebEvent) => listener(event);
    ipcRenderer.on("desktop:web-event", handler);
    return () => { ipcRenderer.removeListener("desktop:web-event", handler); };
  },
};

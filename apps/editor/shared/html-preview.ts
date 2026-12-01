export const HTML_PREVIEW_API = "/api/html-preview";
export const isHtmlPreviewFile = (path: string): boolean => /\.html?$/i.test(path);
export const htmlPreviewAuthority = /^([a-f0-9]{32})\.localhost(?::(\d+))?$/;

export function htmlPreviewFrameSource(port: number): string {
  return `http://*.localhost:${port}`;
}

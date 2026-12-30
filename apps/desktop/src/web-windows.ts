import { app, BrowserWindow, screen, type BrowserWindowConstructorOptions, type DownloadItem, type Rectangle, type Session, type WebContents, type WebPreferences } from "electron";
import { countsAsPress, webUrl } from "../../editor/shared/web-tab.ts";
import { webWindowKind, type WebWindowKind } from "./web-session.ts";

export type OpenWebWindow = (kind: WebWindowKind, options: BrowserWindowConstructorOptions & { webContents: WebContents }) => void;

// An adopted page also needs these: Electron otherwise resets its preferences to the defaults.
export const webPreferences = (session: Session): WebPreferences => ({
  session, sandbox: true, contextIsolation: true, webSecurity: true, nodeIntegration: false,
  backgroundThrottling: false, disableDialogs: true, navigateOnDragDrop: false, focusOnNavigation: false,
});

const openedPages = new WeakSet<WebContents>();

/** A window opened only for a download never gets a page. It stays until the Save dialog is answered. */
export function closeAfterDownload(item: DownloadItem, contents: WebContents) {
  if (!openedPages.has(contents) || contents.getURL()) return;
  const settle = () => {
    if (item.getState() === "progressing" && !item.getSavePath()) return;
    item.off("updated", settle);
    if (!contents.isDestroyed()) contents.close();
  };
  item.on("updated", settle);
  item.once("done", settle);
}

/** Navigation and new-window rules shared by web tabs and the popups they open. */
export function guardWebPage(contents: WebContents, blocked: (url: URL) => boolean, visible: () => boolean, open: OpenWebWindow) {
  // A page can request multiple windows from one press, or without any input.
  let openUntil = 0;
  const press = () => { openUntil = performance.now() + 5_000; };
  // Unlike input-event, this includes presses inside cross-origin frames.
  contents.on("before-mouse-event", (_, mouse) => { if (mouse.type === "mouseDown") press(); });
  contents.on("did-navigate", () => { openUntil = 0; });
  contents.setWindowOpenHandler(details => {
    const allowed = performance.now() < openUntil;
    openUntil = 0;
    const url = webUrl(details.url);
    // Sites open an empty window during the press and choose its address later.
    if (!allowed || !visible() || (url ? blocked(url) : !/^about:blank(?:[?#]|$)/.test(details.url))) return { action: "deny" };
    return {
      action: "allow", outlivesOpener: true,
      overrideBrowserWindowOptions: { webPreferences: webPreferences(contents.session) },
      createWindow(options) {
        const { webContents } = options as Parameters<OpenWebWindow>[1];
        openedPages.add(webContents);
        open(webWindowKind(details), { ...options, webContents });
        return webContents;
      },
    };
  });
  const guard = (event: { url: string; preventDefault(): void }) => {
    if (!webUrl(event.url)) event.preventDefault();
  };
  contents.on("will-frame-navigate", guard);
  contents.on("will-redirect", guard);
  return (input: Electron.Input) => { if (!input.isAutoRepeat && countsAsPress(input.key)) press(); };
}

/** A page's title, or nothing when Chromium substitutes the formatted address. */
export function pageTitle(contents: WebContents, title = contents.getTitle()) {
  const address = contents.getURL();
  const own = webUrl(title) ?? webUrl("http://" + title);
  if (title === address || own && own.href === webUrl(address)?.href) return "";
  return (webUrl(title)?.href ?? title).slice(0, 256);
}

/** There is no address field: the title always starts with the site that owns the committed page. */
export function openWebPopup(parent: BrowserWindow, options: Parameters<OpenWebWindow>[1], blocked: (url: URL) => boolean, open: OpenWebWindow) {
  const contents = options.webContents;
  // Never spread the options: a page chooses them through window.open features.
  const popup = new BrowserWindow({
    parent, webContents: contents, webPreferences: webPreferences(contents.session), show: false, useContentSize: true,
    width: options.width, height: options.height, minWidth: 320, minHeight: 240, fullscreenable: false,
  } as BrowserWindowConstructorOptions);
  const retitle = (failed = false) => {
    const { url, origin } = contents.mainFrame;
    // The end of a long host names its owner, so keep it when the title bar has no room for all of it.
    const host = ((webUrl(url) ?? webUrl(origin))?.host ?? "about:blank").replace(/^.+(?=.{40}$)/, "…");
    const title = failed ? app.getLocale().startsWith("ko") ? "페이지를 열 수 없습니다" : "This page could not be opened"
      : pageTitle(contents).replace(/[\p{C}\s]+/gu, " ").trim();
    popup.setTitle(title ? `${host} — ${title}` : host);
  };
  const fit = ({ x, y, width, height }: Rectangle) => {
    const area = screen.getDisplayMatching(parent.getBounds()).workArea;
    const w = Math.min(width, area.width), h = Math.min(height, area.height);
    popup.setBounds({ width: w, height: h, x: Math.max(area.x, Math.min(x, area.x + area.width - w)),
      y: Math.max(area.y, Math.min(y, area.y + area.height - h)) });
  };
  popup.on("page-title-updated", event => { event.preventDefault(); retitle(); });
  contents.on("did-navigate", () => retitle());
  contents.on("did-fail-load", (_, code, _reason, _address, main) => { if (main && code !== -3) retitle(true); });
  contents.on("content-bounds-updated", (event, bounds) => {
    event.preventDefault();
    const outer = popup.getBounds(), inner = popup.getContentBounds();
    fit({ x: bounds.x, y: bounds.y, width: bounds.width + outer.width - inner.width, height: bounds.height + outer.height - inner.height });
  });
  // A page without a visible question must not keep its window, or the app, from closing.
  contents.on("will-prevent-unload", event => event.preventDefault());
  contents.on("render-process-gone", () => popup.destroy());
  const press = guardWebPage(contents, blocked, () => parent.isVisible() && popup.isVisible(), open);
  contents.on("before-input-event", (_, input) => { if (input.type === "keyDown") press(input); });
  const { width, height } = popup.getBounds(), owner = parent.getBounds();
  fit({ width, height, x: options.x ?? Math.round(owner.x + (owner.width - width) / 2),
    y: options.y ?? Math.round(owner.y + (owner.height - height) / 2) });
  retitle();
  popup.show();
  return popup;
}

import { WebContentsView, nativeImage, session, shell, type BrowserWindow, type Session } from "electron";
import { forwardsWebKey, webUrl, type WebEvent, type WebPage } from "../../editor/shared/web-tab.ts";
import { captureBounds } from "./screen-capture.ts";
import { protectWebSession } from "./web-session.ts";

// Only send a small decoded icon to the Editor. Its own session must never fetch the site's resources.
async function siteIcon(ses: Session, url: URL, signal: AbortSignal) {
  const response = await ses.fetch(url.href, { signal, redirect: "error", credentials: "omit" });
  if (!response.ok || !response.body) return;
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > 256 * 1024) return;
    chunks.push(Buffer.from(chunk));
  }
  const image = nativeImage.createFromBuffer(Buffer.concat(chunks));
  if (!image.isEmpty()) return image.resize({ width: 32, height: 32 }).toDataURL();
}

function createTab(win: BrowserWindow, id: string, ses: Session, blocked: (url: URL) => boolean) {
  const view = new WebContentsView({ webPreferences: {
    session: ses, sandbox: true, contextIsolation: true, webSecurity: true, nodeIntegration: false,
    backgroundThrottling: false, disableDialogs: true, navigateOnDragDrop: false, focusOnNavigation: false,
  } });
  view.setVisible(false);
  win.contentView.addChildView(view);
  const contents = view.webContents;
  const history = contents.navigationHistory;
  let fullscreen = false;
  let disposed = false;
  let icon: AbortController | undefined;
  let page: WebPage = { url: "", title: "", loading: false, shown: false, back: false, forward: false };
  const send = (event: WebEvent) => {
    if (!disposed && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send("desktop:web-event", event);
  };
  const update = (patch: Partial<WebPage>) => {
    if (disposed || contents.isDestroyed()) return;
    page = { ...page, ...patch, back: history.canGoBack(), forward: history.canGoForward() };
    send({ id, page });
  };
  const external = (address: string) => {
    const url = webUrl(address);
    if (url && !blocked(url)) void shell.openExternal(url.href).catch(() => {});
  };
  // A page can request multiple windows from one press, or without any input.
  let openUntil = 0;
  const allowOneWindow = () => { openUntil = performance.now() + 5_000; };
  contents.on("input-event", (_, input) => {
    if (input.type !== "mouseDown") return;
    allowOneWindow();
    // A shell menu can open without the native page losing focus.
    send({ id, focused: true });
  });
  contents.setWindowOpenHandler(({ url }) => {
    const allowed = performance.now() < openUntil;
    openUntil = 0;
    if (allowed && view.getVisible()) external(url);
    return { action: "deny" };
  });
  const guard = (event: { url: string; preventDefault(): void }) => {
    if (!webUrl(event.url)) event.preventDefault();
  };
  contents.on("will-frame-navigate", guard);
  contents.on("will-redirect", guard);
  contents.on("focus", () => send({ id, focused: true }));
  contents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const shortcut = { key: input.key, code: input.code, ctrlKey: input.control, metaKey: input.meta,
      shiftKey: input.shift, altKey: input.alt, repeat: input.isAutoRepeat, isComposing: input.isComposing };
    if (!forwardsWebKey(shortcut, fullscreen)) {
      if (!input.isAutoRepeat) allowOneWindow();
      return;
    }
    event.preventDefault();
    if (shortcut.key.toLowerCase() !== "s") win.webContents.focus();
    send({ id, shortcut });
  });
  // Electron doesn't repeat the favicon event when the icon is unchanged.
  // Recheck the committed origin as a redirect may have crossed sites.
  const retainedIcon = (target: URL) => {
    if (target.origin === webUrl(page.url)?.origin) return page.icon;
    icon?.abort();
  };
  contents.on("did-start-navigation", event => {
    if (!event.isMainFrame || event.isSameDocument) return;
    const target = webUrl(event.url);
    if (!target) return;
    update({ url: target.href, loading: true, shown: page.shown && !page.error, title: "", icon: retainedIcon(target), error: undefined });
  });
  contents.on("did-navigate", (_, address) => {
    openUntil = 0;
    const url = webUrl(address);
    if (url && !page.error) update({ url: url.href, shown: true, icon: retainedIcon(url) });
  });
  contents.on("did-navigate-in-page", (_, address, main) => {
    const url = webUrl(address);
    if (main && url) update({ url: url.href });
  });
  contents.on("did-fail-load", (_, code, _reason, address, main) => {
    if (disposed || !main || code === -3) return;
    const url = webUrl(address);
    const error = url && blocked(url) ? "blocked" : code === -201 ? "expired"
      : code <= -200 && code > -300 ? "certificate" : "connection";
    view.setVisible(false);
    update({ error, shown: false, loading: false, url: url?.href ?? page.url, title: "", icon: undefined });
  });
  const tabTitle = (title: string) => (webUrl(title)?.href ?? title).slice(0, 256);
  contents.on("did-stop-loading", () => {
    if (!disposed && !page.error) update({ loading: false, url: webUrl(contents.getURL())?.href ?? "", title: tabTitle(contents.getTitle()) });
  });
  contents.on("page-title-updated", (_, title) => {
    if (!page.error) update({ title: tabTitle(title) });
  });
  contents.on("page-favicon-updated", (_, links) => {
    const url = webUrl(links[0]);
    icon?.abort();
    if (!url || page.error || blocked(url)) return update({ icon: undefined });
    icon = new AbortController();
    const { signal } = icon;
    void siteIcon(ses, url, signal).then(value => {
      if (!signal.aborted && !page.error) update({ icon: value });
    }).catch(() => {});
  });
  contents.on("render-process-gone", () => {
    if (disposed) return;
    view.setVisible(false);
    update({ loading: false, shown: false, error: "connection" });
  });

  const navigate = (value: unknown) => {
    const url = webUrl(value);
    if (!url) throw new Error("Invalid web address.");
    if (blocked(url)) {
      contents.stop();
      view.setVisible(false);
      update({ url: url.href, title: "", shown: false, loading: false, error: "blocked", icon: undefined });
      return;
    }
    void contents.loadURL(url.href).catch(() => { /* did-fail-load owns the localized error. */ });
  };
  return {
    close() {
      disposed = true;
      icon?.abort();
      if (!win.isDestroyed()) win.contentView.removeChildView(view);
      if (!contents.isDestroyed()) contents.close();
    },
    async run(action: unknown, value: unknown) {
      switch (action) {
        case "navigate": return navigate(value);
        case "back": if (history.canGoBack()) history.goBack(); return;
        case "forward": if (history.canGoForward()) history.goForward(); return;
        case "reload": if (page.error) navigate(page.url); else contents.reload(); return;
        case "stop": contents.stop(); return;
        case "external": return external(page.url);
        case "focus": if (view.getVisible()) contents.focus(); return;
        case "hide": view.setVisible(false); return;
        case "show": {
          if (page.error) return;
          try {
            const bounds = captureBounds(value, win.webContents.getZoomFactor(), win.getContentSize());
            const flag = (value as { fullscreen?: unknown }).fullscreen;
            if (typeof flag !== "boolean") throw new Error("Invalid full screen flag.");
            fullscreen = flag;
            view.setBounds(bounds);
            view.setVisible(true);
          } catch { view.setVisible(false); }
          return;
        }
        case "capture": {
          if (!view.getVisible()) return;
          const image = await contents.capturePage();
          // A resize or panel slide can already have hidden the view. Preload accepts only
          // the canvas still waiting for this capture, even across a quick close and reopen.
          if (disposed || image.isEmpty()) return;
          const scaleFactor = Math.max(...image.getScaleFactors());
          return { pixels: image.toBitmap({ scaleFactor }), width: image.getSize(scaleFactor).width };
        }
        default: throw new Error("Unknown web tab action.");
      }
    },
  };
}

export function webTabs(primary: () => BrowserWindow, connectedPort: () => number | undefined) {
  const tabs = new Map<string, ReturnType<typeof createTab>>();
  let partition: { session: Session; blocked: (url: URL) => boolean } | undefined;
  let owner: BrowserWindow | undefined;
  const clear = () => {
    for (const tab of tabs.values()) tab.close();
    tabs.clear();
  };
  return (id: unknown, action: unknown, value: unknown) => {
    if (typeof id !== "string" || !/^web-\d+$/.test(id)) throw new Error("Invalid web tab.");
    if (action === "create") {
      const win = primary();
      if (!partition) {
        const ses = session.fromPartition("persist:web-tabs");
        partition = { session: ses, blocked: protectWebSession(ses, connectedPort) };
      }
      if (owner !== win) {
        owner = win;
        win.webContents.on("did-navigate", clear);
        win.webContents.on("render-process-gone", clear);
        win.once("closed", clear);
      }
      if (!tabs.has(id)) tabs.set(id, createTab(win, id, partition.session, partition.blocked));
      return;
    }
    const tab = tabs.get(id);
    if (action !== "close") return tab?.run(action, value);
    tabs.delete(id);
    tab?.close();
  };
}

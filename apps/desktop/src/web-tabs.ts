import { jiraConnection } from "./jira.ts";
import { WebContentsView, nativeImage, session, shell, BrowserWindow, type Session, type WebContents } from "electron";
import { forwardsWebKey, webUrl, type WebEvent, type WebPage, type WebSearch } from "../../editor/shared/web-tab.ts";
import { captureBounds } from "./screen-capture.ts";
import { protectWebSession } from "./web-session.ts";
import { closeAfterDownload, guardWebPage, openWebPopup, pageTitle, webPreferences, type OpenWebWindow } from "./web-windows.ts";

// A worker's outstanding fetch can renew a cookie even after its last page is gone.
async function stopWebServiceWorkers(ses: Session) {
  const running = () => Object.keys(ses.serviceWorkers.getAllRunning()).length > 0;
  if (!running()) return;
  // A blank target in this partition also works when there are no open tabs.
  const view = new WebContentsView({ webPreferences: webPreferences(ses) });
  const { webContents } = view;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Web tab service workers did not stop.")), 5_000);
  });
  try {
    webContents.debugger.attach();
    try {
      await Promise.race([webContents.debugger.sendCommand("ServiceWorker.enable"), timeout]);
      await Promise.race([webContents.debugger.sendCommand("ServiceWorker.stopAllWorkers"), timeout]);
    } finally {
      webContents.debugger.detach();
    }
    while (running()) await Promise.race([new Promise(resolve => setTimeout(resolve, 25)), timeout]);
  } finally {
    clearTimeout(timer);
    view.webContents.close();
  }
}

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

function createTab(win: BrowserWindow, id: string, ses: Session, blocked: (url: URL) => boolean,
  openTab: (contents: WebContents, background: boolean) => void, opened?: WebContents) {
  const view = new WebContentsView({ webPreferences: webPreferences(ses), ...(opened && { webContents: opened }) });
  view.setVisible(false);
  win.contentView.addChildView(view);
  const contents = view.webContents;
  const history = contents.navigationHistory;
  let fullscreen = false;
  let disposed = false;
  let icon: AbortController | undefined;
  let siteImage: { origin: string; image: string | undefined } | undefined;
  let search: Omit<WebSearch, "step"> | undefined;
  let searchId: number | undefined;
  const popups = new Set<BrowserWindow>();
  let page: WebPage = { url: "", title: "", loading: false, shown: false, back: false, forward: false };
  const send = (event: WebEvent) => {
    if (!disposed && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send("desktop:web-event", event);
  };
  // A committed page can still fail or be stopped. Wait for completion and a real
  // presentation, in either order. Hidden tabs and overlays defer the visit.
  let finished = false;
  let recorded: WebPage | undefined;
  let restoring: string | undefined;
  const visit = () => {
    if (disposed || !finished || !page.shown || !page.url || page.error || page.loading ||
        !view.getVisible() || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return;
    if (restoring === page.url) return;
    restoring = undefined;
    const refresh = recorded?.url === page.url;
    if (refresh && recorded?.title === page.title && recorded.icon === page.icon) return;
    recorded = page;
    send({ id, visit: page, refresh });
  };
  const update = (patch: Partial<WebPage>) => {
    if (disposed || contents.isDestroyed()) return;
    page = { ...page, ...patch, back: history.canGoBack(), forward: history.canGoForward() };
    send({ id, page });
    visit();
  };
  const external = (address: string) => {
    const url = webUrl(address);
    if (url && !blocked(url)) void shell.openExternal(url.href).catch(() => {});
  };
  // A popup belongs to the tab, including one opened from another popup.
  const open: OpenWebWindow = (kind, options) => {
    if (kind !== "popup") return openTab(options.webContents, kind === "background");
    const popup = openWebPopup(win, options, blocked, open);
    popups.add(popup);
    popup.once("closed", () => popups.delete(popup));
  };
  const closePopups = () => { for (const popup of popups) popup.destroy(); };
  // Hiding or minimizing the main window leaves the view itself visible.
  const press = guardWebPage(contents, blocked, () => !disposed && win.isVisible() && view.getVisible(), open);
  // A shell menu can open without the native page losing focus.
  contents.on("before-mouse-event", (_, mouse) => { if (mouse.type === "mouseDown") send({ id, focused: true }); });
  contents.on("focus", () => send({ id, focused: true }));
  contents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const shortcut = { key: input.key, code: input.code, ctrlKey: input.control, metaKey: input.meta,
      shiftKey: input.shift, altKey: input.alt, repeat: input.isAutoRepeat, isComposing: input.isComposing };
    if (!forwardsWebKey(shortcut, fullscreen, !!search)) return press(input);
    event.preventDefault();
    if (shortcut.key.toLowerCase() !== "s" && shortcut.key !== "F3") win.webContents.focus();
    send({ id, shortcut });
  });
  // Electron doesn't repeat the favicon event when the icon is unchanged, even after a failed load.
  // Recheck the committed origin as a redirect may have crossed sites.
  const retainedIcon = (target: URL) => {
    if (target.origin === siteImage?.origin) return siteImage.image;
  };
  contents.on("did-start-navigation", event => {
    if (!event.isMainFrame || event.isSameDocument) return;
    const target = webUrl(event.url);
    if (!target) return;
    if (page.url) restoring = undefined;
    finished = false;
    recorded = undefined;
    update({ url: target.href, loading: true, shown: page.shown && !page.error, title: "", icon: retainedIcon(target), error: undefined });
  });
  const find = (step?: WebSearch["step"]) => {
    if (search && page.shown && view.getVisible()) searchId = contents.findInPage(search.text, { matchCase: search.matchCase, findNext: !step, forward: step !== -1 });
  };
  contents.on("found-in-page", (_, { requestId, finalUpdate, activeMatchOrdinal, matches }) => {
    if (search && requestId === searchId && finalUpdate) send({ id, found: { current: activeMatchOrdinal, total: matches } });
  });
  contents.on("did-navigate", (_, address) => {
    // Chromium reports an empty result for the old request while the previous page goes away.
    searchId = undefined;
    send({ id, found: null });
    const url = webUrl(address);
    // The opener can write into a window it opened without an address.
    if (!url) update({ url: "", title: "", icon: undefined, shown: true, loading: false, error: undefined });
    else if (!page.error) update({ url: url.href, shown: true, icon: retainedIcon(url) });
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
    update({ error, shown: false, loading: false, url: url?.href ?? page.url, title: "", icon: url && retainedIcon(url) });
  });
  contents.on("did-finish-load", () => {
    finished = true;
    visit();
  });
  contents.on("did-stop-loading", () => {
    if (disposed || page.error) return;
    update({ loading: false, url: webUrl(contents.getURL())?.href ?? "", title: pageTitle(contents) });
    if (searchId === undefined) find();
  });
  contents.on("page-title-updated", (_, title) => {
    if (!page.error) update({ title: pageTitle(contents, title) });
  });
  contents.on("page-favicon-updated", (_, links) => {
    if (page.error) return;
    const url = webUrl(links[0]);
    const origin = webUrl(page.url)?.origin;
    icon?.abort();
    if (!url || !origin || blocked(url)) {
      siteImage = undefined;
      return update({ icon: undefined });
    }
    icon = new AbortController();
    const { signal } = icon;
    void siteIcon(ses, url, signal).then(image => {
      if (signal.aborted) return;
      siteImage = { origin, image };
      const current = webUrl(page.url);
      update({ icon: current && retainedIcon(current) });
    }).catch(() => {});
  });
  contents.on("render-process-gone", () => {
    if (disposed) return;
    view.setVisible(false);
    update({ loading: false, shown: false, error: "connection" });
  });
  const dispose = () => {
    disposed = true;
    icon?.abort();
    closePopups();
  };
  // A page can close a window that a script opened.
  contents.once("destroyed", () => {
    send({ id, closed: true });
    dispose();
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
    closePopups, visit,
    // Recreating the view to clear sign-in data is not a new visit.
    restore(address: string) {
      restoring = address;
      navigate(address);
    },
    get address() { return page.url; },
    get query() { return search; },
    async suspend() {
      // Drop the still and detach the area watcher before replacing this native view.
      update({ shown: false, loading: false, icon: undefined, title: "" });
      const closed = [contents, ...Array.from(popups, popup => popup.webContents)]
        .filter(target => !target.isDestroyed())
        .map(target => new Promise<void>(resolve => target.once("destroyed", () => resolve())));
      this.close();
      await Promise.all(closed);
    },
    close() {
      dispose();
      if (contents.isDestroyed()) return;
      if (!win.isDestroyed()) win.contentView.removeChildView(view);
      contents.close();
    },
    async run(action: unknown, value: unknown) {
      if (disposed) return;
      switch (action) {
        case "create": update({}); return;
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
            visit();
            // A replacement view has no layout for findInPage until its first show.
            if (searchId === undefined && !page.loading) find();
          } catch { view.setVisible(false); }
          return;
        }
        case "find": {
          const { text, matchCase, step } = (value ?? {}) as WebSearch;
          if (typeof text !== "string" || typeof matchCase !== "boolean" || ![undefined, 1, -1].includes(step)) throw new Error("Invalid web search.");
          search = text ? { text, matchCase } : undefined;
          searchId = undefined;
          if (search) find(step);
          else contents.stopFindInPage("clearSelection");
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
  let sequence = 0;
  const clear = () => {
    for (const tab of tabs.values()) tab.close();
    tabs.clear();
  };
  const add = (win: BrowserWindow, id: string, { session, blocked }: NonNullable<typeof partition>, opened?: WebContents) => {
    const tab = createTab(win, id, session, blocked, (contents, background) => {
      const next = `web-page-${++sequence}`;
      add(win, next, { session, blocked }, contents);
      win.webContents.send("desktop:web-event", { id: next, opener: id, background } satisfies WebEvent);
    }, opened);
    tabs.set(id, tab);
    return tab;
  };
  const webPartition = () => {
    if (!partition) {
      const ses = session.fromPartition("persist:web-tabs");
      partition = { session: ses, blocked: protectWebSession(ses, connectedPort) };
      ses.on("will-download", (_event, item, contents) => closeAfterDownload(item, contents));
    }
    return partition;
  };
  let clearing: Promise<void> | undefined;
  const jira = (save: (input: unknown) => Promise<unknown>) => jiraConnection(
    (url, init) => webPartition().session.fetch(String(url), init),
    baseUrl => {
      const { session } = webPartition();
      const parent = primary();
      const popup = new BrowserWindow({ parent, modal: true, width: 900, height: 760,
        autoHideMenuBar: true, title: new URL(baseUrl).origin, webPreferences: webPreferences(session) });
      popup.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      popup.on("page-title-updated", event => event.preventDefault());
      popup.webContents.on("did-navigate", (_, url) => popup.setTitle(new URL(url).origin));
      const close = () => { if (!popup.isDestroyed()) popup.destroy(); };
      parent.once("hide", close);
      const closed = new Promise<void>(resolve => popup.once("closed", () => { parent.off("hide", close); resolve(); }));
      void popup.loadURL(baseUrl).catch((error: NodeJS.ErrnoException) => {
        // A script, form or link can start SSO navigation before the first load finishes.
        if (error?.errno !== -3 && error?.code !== "ERR_ABORTED") close();
      });
      return { close, closed };
    }, save);
  const clearData = async () => {
    const win = primary();
    const target = webPartition();
    const previous = [...tabs];
    try {
      await Promise.all(previous.map(([, tab]) => tab.suspend()));
      await stopWebServiceWorkers(target.session);
      await target.session.closeAllConnections();
      await target.session.clearData();
      await target.session.clearAuthCache();
    } finally {
      // A close or shell reload during the clear invalidates the original tab.
      for (const [id, tab] of previous) {
        if (tabs.get(id) !== tab || win.isDestroyed()) continue;
        const next = add(win, id, target);
        if (tab.query) await next.run("find", tab.query);
        if (tab.address) next.restore(tab.address);
        else await next.run("create", undefined);
      }
    }
  };
  const run = async (id: unknown, action: unknown, value: unknown) => {
    if (id === null && action === "clear-data" && value === undefined) {
      if (!clearing) clearing = clearData().finally(() => { clearing = undefined; });
      await clearing;
      return true;
    }
    if (typeof id !== "string" || !/^web-(?:page-)?\d+$/.test(id)) throw new Error("Invalid web tab.");
    if (action === "create" && !tabs.has(id)) {
      // The page can close its own new tab before the shell shows it.
      if (id.startsWith("web-page-")) return;
      const win = primary();
      if (owner !== win) {
        owner = win;
        win.webContents.on("did-navigate", clear);
        win.webContents.on("render-process-gone", clear);
        win.once("closed", clear);
        // Closing to the tray only hides the main window. Windows leaves its owned windows visible.
        const resume = () => { for (const tab of tabs.values()) tab.visit(); };
        win.on("show", resume);
        win.on("restore", resume);
        win.on("hide", () => { for (const tab of tabs.values()) tab.closePopups(); });
      }
      add(win, id, webPartition());
      return;
    }
    const tab = tabs.get(id);
    // New shell tabs may mount and unmount during a clear. Register their blank views
    // immediately, but never load a page until removal settles or replay an old shell's request.
    if (clearing && action === "navigate") {
      await clearing.catch(() => {});
      if (tabs.get(id) !== tab) return;
    }
    if (action !== "close") return tab?.run(action, value);
    tabs.delete(id);
    tab?.close();
  };
  return Object.assign(run, { jira });
}

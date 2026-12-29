import path from "node:path";
import { app, BrowserWindow, dialog, systemPreferences } from "electron";
import { brand } from "../../../brand.ts";
import { DESKTOP_ORIGIN } from "../../editor/shared/desktop-origin.ts";
import { INSTALLATION_CLOSE_MESSAGE } from "./installation-lifecycle.ts";

export type BootStage = "checking" | "starting" | "connecting" | "opening";

/** Lives only through the first interactive handoff. Never owns a daemon or an Editor bridge. */
export class BootWindow {
  private readonly start = Date.now();
  private stage: BootStage = "checking";
  private window?: BrowserWindow;
  private delay?: ReturnType<typeof setTimeout>;
  private paint?: ReturnType<typeof setTimeout>;
  private minimum?: ReturnType<typeof setTimeout>;
  private handingOff = false;

  constructor(private root: string, hidden: boolean, private log: (line: string) => void,
      private cancel: () => void, private check: () => void) {
    if (!hidden) this.delay = setTimeout(() => this.open(), 300);
  }

  progress(stage: BootStage) {
    this.stage = stage;

    this.window?.webContents.send("boot:stage", stage);
  }

  settled(opening: boolean) {
    clearTimeout(this.delay);
    if (opening) this.progress("opening");
  }

  get waiting() { return this.paint !== undefined || this.minimum !== undefined; }

  focus() { if (this.window?.isVisible()) this.window.focus(); }

  open() {
    clearTimeout(this.delay);
    if (this.window) return this.focus();
    try {
      const boot = this.window = new BrowserWindow({
        width: 480, height: 384, show: false, frame: false, transparent: true, hasShadow: false,
        resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
        icon: path.join(this.root, "icon.ico"),
        webPreferences: {
          preload: path.join(this.root, "boot-preload.cjs"),
          contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
          spellcheck: false, devTools: !app.isPackaged,
        },
      });
      const reduce = systemPreferences.getAnimationSettings().prefersReducedMotion;
      const url = `${DESKTOP_ORIGIN}/boot.html?start=${this.start}&stage=${this.stage}&reduce=${reduce}`;
      const contents = boot.webContents;
      contents.setWindowOpenHandler(() => ({ action: "deny" }));
      contents.on("will-navigate", event => event.preventDefault());
      contents.on("will-redirect", event => event.preventDefault());
      contents.ipc.on("boot:cancel", event => {
        if (this.window === boot && !this.handingOff && event.sender === contents &&
            event.senderFrame === contents.mainFrame && event.senderFrame.url === url) this.cancel();
      });
      // The installer also sends WM_CLOSE to the hidden primary window, in either order.
      let installation = false;
      if (process.platform === "win32") boot.hookWindowMessage(INSTALLATION_CLOSE_MESSAGE, () => { installation = true; });
      boot.once("closed", () => {
        if (this.window !== boot) return;
        this.window = undefined;
        if (!installation && !this.handingOff) this.cancel();
      });
      const failed = (error: unknown) => {
        if (this.window === boot && !this.handingOff) this.failed(error);
      };
      contents.once("render-process-gone", (_event, details) => failed(details.reason));
      contents.once("preload-error", (_event, _path, error) => failed(error));
      contents.once("did-finish-load", () => contents.send("boot:stage", this.stage));
      this.paint = setTimeout(() => failed("boot window did not paint"), 15_000);
      boot.once("ready-to-show", () => {
        if (this.window !== boot) return;
        clearTimeout(this.paint);
        this.paint = undefined;
        boot.show();
        this.log(`boot shown after ${Date.now() - this.start}ms`);
        this.minimum = setTimeout(() => { this.minimum = undefined; this.check(); }, 700);
      });
      void boot.loadURL(url).catch(failed);
    } catch (error) { this.failed(error); }
  }

  private failed(error: unknown) {
    this.log(`boot window failed: ${String(error)}`);
    dialog.showErrorBox(brand.name.en, `The startup window could not open.\n${String(error)}`);
    this.cancel();
  }

  reveal(editor: BrowserWindow, failed: boolean) {
    this.handingOff = true;
    const boot = this.window;
    const visible = boot && boot.isVisible();
    const animate = visible && !failed && !systemPreferences.getAnimationSettings().prefersReducedMotion;
    if (animate) editor.setOpacity(0);
    if (visible && !boot.isFocused()) editor.showInactive();
    else editor.show();
    const begin = animate ? performance.now() : 0;
    const finish = () => {
      if (!editor.isDestroyed() && animate) {
        const opacity = this.window ? Math.min(1, (performance.now() - begin) / 200) : 1;
        editor.setOpacity(opacity);
        if (opacity < 1) { setTimeout(finish, 16); return; }
      }
      this.dispose();
      if (!editor.isDestroyed()) this.log(`window shown after ${Date.now() - this.start}ms`);
    };
    finish();
  }

  dispose() {
    clearTimeout(this.delay);
    clearTimeout(this.paint);
    clearTimeout(this.minimum);
    this.paint = this.minimum = undefined;
    const boot = this.window;
    this.window = undefined;
    boot?.destroy();
  }
}
